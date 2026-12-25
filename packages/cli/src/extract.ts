import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { containedFile } from './files.ts'
import { parseInterface } from './interface.ts'
import { parseJson, UserError } from './problems.ts'

/**
 * Fails if `extract` may not write to `path`, whose directory is a real one: the file is a link, or something else than
 * an older interface, for example because of a typing error in `--interface`.
 */
export function checkInterfacePath(path: string): void {
  containedFile(dirname(path), basename(path))
  if (existsSync(path) && !isInterface(readFileSync(path, 'utf8'))) {
    throw new UserError(
      `${path} exists and is not interface JSON, so extract does not replace it. Delete it, or choose another file with --interface`,
    )
  }
}

/** Whether `extract` could have written this: it only writes what `parseInterface` accepts. */
function isInterface(text: string): boolean {
  try {
    parseInterface(parseJson(text, ''))
    return true
  } catch (e) {
    if (e instanceof UserError) return false
    throw e
  }
}

/**
 * Runs the Blood package in `bloodDir`, whose `main` prints `<Service>.rn_interface()` when it
 * gets `--rn-interface`. Returns that JSON, validated and indented.
 */
export function extractInterface(bloodDir: string): string {
  const command = 'blood run . -- --rn-interface'
  const run = spawnSync('blood', ['run', '.', '--', '--rn-interface'], {
    // Blood looks for the package from its working directory, not from the path it is given.
    cwd: bloodDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (run.error !== undefined) {
    const missing = (run.error as NodeJS.ErrnoException).code === 'ENOENT'
    throw new UserError(
      missing ? '`blood` was not found on PATH; install Blood first' : `cannot run \`${command}\`: ${run.error.message}`,
    )
  }
  if (run.status !== 0) {
    const how = run.status === null ? `was killed by ${run.signal}` : `failed with exit code ${run.status}`
    throw new UserError(`\`${command}\` in ${bloodDir} ${how}\n${run.stderr.trimEnd()}`)
  }
  if (run.stdout.trim() === '') {
    throw new UserError(`\`${command}\` printed nothing; its main must print rn_interface() for --rn-interface`)
  }
  const source = `the output of \`${command}\``
  const json = parseJson(run.stdout, source)
  parseInterface(json, source)
  return `${JSON.stringify(json, null, 2)}\n`
}
