import { existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, resolve } from 'node:path'
import type { Config } from './config.ts'
import { nitrogenArgs, NITRO_VERSION } from './emit/npm.ts'
import { contained } from './files.ts'
import { LIB_DIR, NITROGEN_DIR } from './layout.ts'
import { UserError } from './problems.ts'
import { findBin, runTool, type Machine } from './tools.ts'

/** Without Nitro's types, nitrogen finds nothing to generate, and says so with exit code 0. */
function requireNitro(root: string): void {
  try {
    createRequire(resolve(root, 'package.json')).resolve('react-native-nitro-modules/package.json')
  } catch {
    throw new UserError(
      `react-native-nitro-modules is not installed in ${root}: run \`npm install\` there (or yarn, pnpm, bun), then try again`,
    )
  }
}

/** Fails if a tool would write outside of the module, through a symbolic link at `path` or anywhere in it. */
function checkOutput(root: string, path: string): void {
  const directory = contained(root, path)
  if (!existsSync(directory)) return
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink()) contained(root, relative(root, join(entry.parentPath, entry.name)))
  }
}

/** Writes the C++ base class from the Nitro spec, and `lib/` from the TypeScript. */
export function runNitrogen(config: Config, root: string, machine: Machine): void {
  requireNitro(root)
  for (const output of [`${NITROGEN_DIR}/generated`, LIB_DIR]) checkOutput(root, output)
  const nitrogen = findBin(root, 'nitrogen')
  const command = nitrogen === undefined ? ['npx', '--yes', `nitrogen@${NITRO_VERSION}`] : [nitrogen]
  runTool(command[0] as string, [...command.slice(1), ...nitrogenArgs(config)], root, machine)
  const spec = `${NITROGEN_DIR}/generated/shared/c++/Hybrid${config.moduleName}Spec.hpp`
  if (!existsSync(join(root, spec))) throw new UserError(`nitrogen did not write ${spec}; see its output above`)

  const tsc = findBin(root, 'tsc')
  if (tsc === undefined) throw new UserError(`typescript is not installed in ${root}: run \`npm install\` there`)
  runTool(tsc, [], root, machine)
}
