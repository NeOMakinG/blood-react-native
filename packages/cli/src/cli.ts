#!/usr/bin/env node
import { existsSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { buildTargets, PLATFORMS, prepare, requireHostBlood, targets } from './build.ts'
import { parseConfig, sameFile, type Config, type Locations } from './config.ts'
import { checkInterfacePath, extractInterface } from './extract.ts'
import { MARKER } from './emit/header.ts'
import { NITRO_VERSION } from './emit/npm.ts'
import {
  checkFiles, containedFile, realDirectory, realFile, refuseLinks, removeFiles, withoutHandWritten, writeFile, writeFiles,
} from './files.ts'
import { bloodPackage, generate, type GeneratedFile } from './generate.ts'
import { scaffold } from './init.ts'
import { parseInterface } from './interface.ts'
import { runtimeDir } from './layout.ts'
import { runNitrogen } from './nitrogen.ts'
import { readJson, UserError } from './problems.ts'
import { runtimeFiles, runtimeLeftovers } from './runtime.ts'
import { runTool, thisMachine } from './tools.ts'

const HELP = `Usage: blood-rn <command> [options]

Commands:
  init [dir]   Create a module with a sample Blood service, then do the same as all
  all          extract, generate, run nitrogen and TypeScript, build
  extract      Run the Blood package and write its interface JSON
  generate     Write the binding and the packaging from the configuration and the interface JSON
  build        Build the Blood library for the platforms
  sync         Only write what Blood needs next to your sources: its manifests and the bridge's library.
               The library is not committed, so do this before \`blood test\` in a fresh clone.
               The other commands do it themselves

Options:
  --platform <name>    init, all, build: android, ios, host, none, or all (default: android, and ios on macOS)
  --no-install         init: stop after generate, without npm install, nitrogen and build
  --config <file>      Configuration (default: blood-rn.json)
  --interface <file>   Interface JSON (default: interface.json next to the configuration)
  --out <dir>          generate: output directory (default: the directory of the configuration)
  --check              generate: write nothing, exit with 1 if a file is missing or out of date
  -h, --help           Show this help
  -v, --version        Show the version
`

/** Wrong command line: exit code 2. */
class UsageError extends Error {}

const OPTIONS = {
  config: { type: 'string' },
  interface: { type: 'string' },
  out: { type: 'string' },
  check: { type: 'boolean' },
  platform: { type: 'string' },
  'no-install': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const

/** The options that each command takes. */
const COMMANDS: Record<string, readonly (keyof typeof OPTIONS)[]> = {
  init: ['platform', 'no-install'],
  all: ['platform', 'config', 'interface'],
  extract: ['config', 'interface'],
  generate: ['config', 'interface', 'out', 'check'],
  build: ['platform', 'config', 'interface'],
  sync: ['config'],
}

function main(argv: string[]): number {
  const { command, dir, options } = parseCommandLine(argv)
  if (options.help === true) {
    process.stdout.write(HELP)
    return 0
  }
  if (options.version === true) {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
    process.stdout.write(`blood-rn ${manifest.version}\n`)
    return 0
  }
  if (command === 'init') {
    init(realDirectory(dir ?? '.'), options.platform ?? 'all', options['no-install'] !== true)
    return 0
  }
  const configPath = realFile(options.config ?? 'blood-rn.json')
  const root = dirname(configPath)
  const interfacePath = realFile(options.interface ?? join(root, 'interface.json'))
  if (command !== 'generate' && sameFile(resolve(interfacePath), resolve(configPath))) {
    throw new UsageError('--interface must not be the configuration file')
  }
  if (options.interface !== undefined && (command === 'extract' || command === 'all')) refuseLinks(options.interface, root)
  if (options.out !== undefined) refuseLinks(options.out, root)
  const outDir = realDirectory(options.out ?? root)
  const locations = { config: configPath, interface: interfacePath, outDir }
  const config = readConfig(locations)
  switch (command) {
    case 'extract':
      requireHostBlood(thisMachine)
      extract(config, locations)
      return 0
    case 'sync':
      sync(config, root)
      return 0
    case 'generate': {
      const files = generatedFiles(config, locations)
      if (options.check === true) {
        // A fresh clone has no copy of the runtime. Then there is nothing to be out of date.
        const runtime = existsSync(join(outDir, runtimeDir(config))) ? runtimeFiles(config) : []
        return checkFiles([...files, ...runtime], runtimeLeftovers(config, outDir), outDir)
      }
      writeWithRuntime(files, config, outDir)
      return 0
    }
    case 'build': {
      const list = targets(options.platform ?? 'all', thisMachine)
      const machine = prepare(list, thisMachine)
      sync(config, root)
      buildTargets(config, root, list, machine)
      return 0
    }
    default:
      all(config, locations, options.platform ?? 'all')
      return 0
  }
}

function parseCommandLine(argv: string[]) {
  const { values: options, positionals } = parse(argv)
  const [command, ...rest] = positionals
  if (options.help === true || options.version === true) return { command, dir: undefined, options }
  if (command === undefined) throw new UsageError('missing command')
  const allowed = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined
  if (allowed === undefined) throw new UsageError(`unknown command "${command}"`)
  const extra = rest[command === 'init' ? 1 : 0]
  if (extra !== undefined) throw new UsageError(`unexpected argument "${extra}"`)
  for (const name of Object.keys(options) as (keyof typeof OPTIONS)[]) {
    if (!allowed.includes(name)) throw new UsageError(`--${name} does not work with ${command}`)
  }
  if (options.platform !== undefined && !PLATFORMS.includes(options.platform)) {
    throw new UsageError(`unknown platform "${options.platform}" (${PLATFORMS.join(', ')})`)
  }
  return { command, dir: rest[0], options }
}

function parse(argv: string[]) {
  try {
    return parseArgs({ args: argv, allowPositionals: true, options: OPTIONS })
  } catch (e) {
    throw new UsageError((e as Error).message)
  }
}

function readConfig(locations: Locations): Config {
  return parseConfig(readJson(locations.config), locations)
}

function generatedFiles(config: Config, { interface: interfacePath, outDir }: Locations): GeneratedFile[] {
  const iface = parseInterface(readJson(interfacePath), interfacePath)
  return withoutHandWritten(generate(config, iface), config, outDir)
}

function writeWithRuntime(files: GeneratedFile[], config: Config, outDir: string): void {
  writeFiles([...files, ...runtimeFiles(config)], outDir)
  removeFiles(runtimeLeftovers(config, outDir), outDir)
}

/** Writes what Blood needs before it can do anything with the package. */
function sync(config: Config, outDir: string): void {
  const bloodDir = join(outDir, config.bloodDir)
  if (!existsSync(bloodDir)) throw new UserError(`bloodDir ${bloodDir} does not exist`)
  writeWithRuntime(bloodPackage(config).filter(({ path }) => !config.handWritten.includes(path)), config, outDir)
}

function extract(config: Config, { interface: interfacePath, outDir }: Locations): void {
  checkInterfacePath(interfacePath)
  const exports = containedFile(outDir, config.outputs.exports)
  sync(config, outDir)
  // an exports file that the author took over (`handWritten`) is never moved, even if it still has the marker
  const keep = config.handWritten.includes(config.outputs.exports)
  writeFile(interfacePath, keep ? extractInterface(join(outDir, config.bloodDir)) : setAside(exports, () => extractInterface(join(outDir, config.bloodDir))))
}

/**
 * Runs `action` without the generated exports. They call the operations by name, so the package
 * would not compile after one is renamed or removed. Exports that the author wrote stay.
 */
function setAside<T>(exports: string, action: () => T): T {
  const content = existsSync(exports) ? readFileSync(exports, 'utf8') : ''
  if (!content.includes(MARKER)) return action()
  const { atime, mtime } = statSync(exports)
  rmSync(exports)
  try {
    return action()
  } finally {
    writeFileSync(exports, content)
    utimesSync(exports, atime, mtime)
  }
}

function all(config: Config, locations: Locations, platform: string): void {
  const { outDir: root } = locations
  requireHostBlood(thisMachine)
  const list = targets(platform, thisMachine)
  const machine = prepare(list, thisMachine)
  extract(config, locations)
  writeWithRuntime(generatedFiles(config, locations), config, root)
  runNitrogen(config, root, thisMachine)
  buildTargets(config, root, list, machine)
}

function init(dir: string, platform: string, install: boolean): void {
  requireHostBlood(thisMachine)
  const { config, files } = scaffold(dir)
  const list = install ? targets(platform, thisMachine) : []
  const machine = prepare(list, thisMachine)
  const locations = { config: join(dir, 'blood-rn.json'), interface: join(dir, 'interface.json'), outDir: dir }
  try {
    for (const { path, content } of files) {
      const file = containedFile(dir, path)
      // The author may have changed the service since an `init` that failed.
      if (!existsSync(file)) writeFile(file, content)
    }
    extract(config, locations)
    writeWithRuntime(generatedFiles(config, locations), config, dir)
    if (install) {
      runTool('npm', ['install'], dir, thisMachine)
      runNitrogen(config, dir, thisMachine)
      buildTargets(config, dir, list, machine)
    }
  } catch (e) {
    if (!(e instanceof UserError)) throw e
    throw new UserError(`${e.message}\n\nThe module is not complete. After fixing this, run the same command again: it continues with the files that are there.`)
  }
  const shown = relative('', dir)
  const cd = shown === '' ? '' : `cd ${shown} && `
  console.log(`
The module is ready. Its source is blood/main.blood, its configuration blood-rn.json; the rest is generated.
After a change: ${cd}${install ? '' : 'npm install && '}blood-rn all

In an Expo app:
  npm install --save-exact react-native-nitro-modules@${NITRO_VERSION}
  npm install --install-links <path of the module>
then add "${config.package.name}" to the plugins of app.json, and build the app: npx expo run:android --all-arch or npx expo run:ios
After a change, install the new copy: npm uninstall ${config.package.name} && npm install --install-links <path of the module>
Then build the app again with the same command. A reload does not load the new library.
Put install-links=true in the .npmrc of the app, or a later npm install replaces the copy by a link.`)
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
