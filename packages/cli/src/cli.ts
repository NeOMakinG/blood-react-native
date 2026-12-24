#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { parseConfig, sameFile, type Config, type Locations } from './config.ts'
import { extractInterface } from './extract.ts'
import { generate } from './generate.ts'
import { parseInterface } from './interface.ts'
import { readJson, UserError } from './problems.ts'

const HELP = `Usage: blood-rn <command> [options]

Commands:
  extract    Run the Blood package and write its interface JSON
  generate   Write the binding from the configuration and the interface JSON

Options:
  --config <file>      Configuration (default: blood-rn.json)
  --interface <file>   Interface JSON (default: interface.json next to the configuration)
  --out <dir>          generate: output directory (default: the directory of the configuration)
  --check              generate: write nothing, exit with 1 if a file is missing or out of date
  -h, --help           Show this help
`

/** Wrong command line: exit code 2. */
class UsageError extends Error {}

function main(argv: string[]): number {
  const { command, options } = parseCommandLine(argv)
  if (options.help === true) {
    process.stdout.write(HELP)
    return 0
  }
  const configPath = options.config ?? 'blood-rn.json'
  const root = dirname(configPath)
  const interfacePath = options.interface ?? join(root, 'interface.json')
  if (command === 'extract' && sameFile(resolve(interfacePath), resolve(configPath))) {
    throw new UsageError('--interface must not be the configuration file')
  }
  switch (command) {
    case 'extract': {
      if (options.out !== undefined || options.check === true) {
        throw new UsageError('--out and --check only work with generate')
      }
      const config = readConfig({ config: configPath, interface: interfacePath, outDir: root })
      write(interfacePath, extractInterface(join(root, config.bloodDir), join(root, config.outputs.exports)))
      return 0
    }
    case 'generate': {
      const outDir = options.out ?? root
      const config = readConfig({ config: configPath, interface: interfacePath, outDir })
      const iface = parseInterface(readJson(interfacePath), interfacePath)
      const files = generate(config, iface).map(({ path, content }) => ({
        path: join(outDir, path),
        content,
      }))
      if (options.check === true) return check(files)
      for (const { path, content } of files) write(path, content)
      return 0
    }
    case undefined:
      throw new UsageError('missing command')
    default:
      throw new UsageError(`unknown command "${command}"`)
  }
}

function parseCommandLine(argv: string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        config: { type: 'string' },
        interface: { type: 'string' },
        out: { type: 'string' },
        check: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    })
    if (positionals.length > 1) throw new UsageError(`unexpected argument "${positionals[1]}"`)
    return { command: positionals[0], options: values }
  } catch (e) {
    throw e instanceof UsageError ? e : new UsageError((e as Error).message)
  }
}

function readConfig(locations: Locations): Config {
  return parseConfig(readJson(locations.config), locations)
}

const isCurrent = (path: string, content: string): boolean =>
  existsSync(path) && readFileSync(path, 'utf8') === content

/** Leaves an up-to-date file alone, so that build tools do not see a change. */
function write(path: string, content: string): void {
  const shown = relative('', path)
  if (isCurrent(path, content)) {
    console.log(`unchanged ${shown}`)
    return
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  console.log(`wrote ${shown}`)
}

function check(files: { path: string; content: string }[]): number {
  const stale = files.filter(({ path, content }) => !isCurrent(path, content))
  for (const { path } of stale) {
    console.error(`${existsSync(path) ? 'out of date' : 'missing'}: ${relative('', path)}`)
  }
  if (stale.length === 0) return 0
  console.error('Run `blood-rn generate` to update.')
  return 1
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (e) {
  if (e instanceof UsageError) {
    console.error(`blood-rn: ${e.message}\n\n${HELP}`)
    process.exitCode = 2
  } else if (e instanceof UserError) {
    console.error(`blood-rn: ${e.message}`)
    process.exitCode = 1
  } else {
    throw e
  }
}
