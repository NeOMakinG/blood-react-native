import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { parseInterface } from './interface.ts'
import { parseJson, UserError } from './problems.ts'

/**
 * Runs the Blood package in `bloodDir`, whose `main` prints `<Service>.rn_interface()` when it
 * gets `--rn-interface`. Returns that JSON, validated and indented. `exportsPath` is the generated
 * exports file: it is compiled too, so an outdated one can make the run fail.
 */
export function extractInterface(bloodDir: string, exportsPath: string): string {
  if (!existsSync(bloodDir)) throw new UserError(`bloodDir ${bloodDir} does not exist`)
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
    const hint = existsSync(exportsPath)
      ? `\nIf the errors are in ${exportsPath}, it is out of date: delete it, then run extract and generate.`
      : ''
    throw new UserError(`\`${command}\` in ${bloodDir} ${how}\n${run.stderr.trimEnd()}${hint}`)
  }
  if (run.stdout.trim() === '') {
    throw new UserError(`\`${command}\` printed nothing; its main must print rn_interface() for --rn-interface`)
  }
  const source = `the output of \`${command}\``
  const json = parseJson(run.stdout, source)
  parseInterface(json, source)
  return `${JSON.stringify(json, null, 2)}\n`
}
