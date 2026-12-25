import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join, posix } from 'node:path'
import type { Config } from './config.ts'
import { HASH_HEADER } from './emit/header.ts'
import { contained } from './files.ts'
import type { GeneratedFile } from './generate.ts'
import { runtimeDir } from './layout.ts'

/** The Blood package `rn`, without its tests. `npm run build` copies these from blood/rn to dist/rn. */
export const RN_FILES = ['package.blood', 'module.blood', 'stash.blood', 'rn_stash.c']

/** The copy of `rn` in the Blood workspace of a module. Git ignores it, also if the author has their own .gitignore. */
export function runtimeFiles(config: Config): GeneratedFile[] {
  const dir = runtimeDir(config)
  return [
    { path: posix.join(dir, '.gitignore'), content: `${HASH_HEADER}*\n` },
    ...RN_FILES.map((file) => ({
      path: posix.join(dir, 'rn', file),
      content: readFileSync(join(import.meta.dirname, 'rn', file), 'utf8'),
    })),
  ]
}

/**
 * Sources in the copy that `rn` does not have, for example from an older blood-rn. Blood would compile them too.
 * On a file system that ignores case, `Module.blood` is the module.blood that was just written, so it is not one.
 */
export function runtimeLeftovers(config: Config, outDir: string): string[] {
  const dir = posix.join(runtimeDir(config), 'rn')
  const copy = contained(outDir, dir)
  if (!existsSync(copy)) return []
  return readdirSync(copy, { withFileTypes: true })
    .filter((entry) => extname(entry.name) === '.blood' && !entry.isDirectory() && !RN_FILES.includes(entry.name.toLowerCase()))
    .map(({ name }) => posix.join(dir, name))
}
