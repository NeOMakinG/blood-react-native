import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { delimiter, dirname, join, relative, resolve } from 'node:path'
import { UserError } from './problems.ts'

/** What the commands know about the computer. Tests replace it. */
export interface Machine {
  os: NodeJS.Platform
  env: NodeJS.ProcessEnv
}

export const thisMachine: Machine = { os: process.platform, env: process.env }

export function isOnPath(command: string, { env }: Machine): boolean {
  return (env['PATH'] ?? '').split(delimiter).some((dir) => dir !== '' && isExecutable(join(dir, command)))
}

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK)
    return statSync(file).isFile()
  } catch {
    return false
  }
}

/** A tool of an npm package installed for `root` or for a directory above it, as in a monorepo. */
export function findBin(root: string, name: string): string | undefined {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const file = join(dir, 'node_modules/.bin', name)
    if (existsSync(file)) return file
    if (dir === dirname(dir)) return undefined
  }
}

/** Runs a command, whose output the user sees, and fails if it fails. */
export function runTool(command: string, args: string[], cwd: string, { env }: Machine): void {
  const shown = [command.startsWith('/') ? relative(cwd, command) : command, ...args].join(' ')
  console.log(`> ${shown}`)
  const { status, signal, error } = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (error !== undefined) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    throw new UserError(missing ? `\`${command}\` was not found on PATH` : `cannot run \`${shown}\`: ${error.message}`)
  }
  if (status !== 0) {
    throw new UserError(`\`${shown}\` ${status === null ? `was killed by ${signal}` : `failed with exit code ${status}`}`)
  }
}
