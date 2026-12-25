import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

export const PACKAGE = join(import.meta.dirname, '..')
export const FIXTURES = join(import.meta.dirname, 'fixtures')
export const GOLDEN = join(import.meta.dirname, 'golden')
export const HELLO_MODULE = join(PACKAGE, '../../examples/hello-module')

/** The golden copy of a generated file. A real `package.json` would change how Node and tsc read its neighbours. */
export function goldenFile(path: string): string {
  return join(GOLDEN, path === 'package.json' ? '_package.json' : path)
}

/** What an earlier `extract` could have written. */
export const OLD_INTERFACE = JSON.stringify({
  version: 1, module: 'hello', service: 'Old', functions: [{ name: 'old', params: [], returns: 'void', fails: [], async: false }],
})

type Json = Record<string, unknown>

const fixture = (name: string): Json => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as Json

/** The configuration of the hello module, with `changes` (undefined removes a key). */
export function helloConfig(changes: Json = {}): unknown {
  return JSON.parse(JSON.stringify({ ...fixture('blood-rn.json'), ...changes }))
}

/** The hello interface with other functions. */
export function helloInterface(functions?: Json[]): unknown {
  return functions === undefined ? fixture('interface.json') : { ...fixture('interface.json'), functions }
}

/** One valid interface function, with `changes`. */
export function fn(name: string, changes: Json = {}): Json {
  return { name, params: [], returns: 'void', fails: [], async: false, ...changes }
}

export function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'blood-rn-test-'))
  t.after(() => rmSync(dir, { recursive: true }))
  return dir
}

/** Imports the generated index.ts and codec.ts in `src`, with `native` as the Nitro object. */
export async function importWrapper(t: TestContext, src: string, native: object) {
  const dir = tempDir(t)
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }')
  writeFileSync(
    join(dir, 'nitro.js'),
    'export const native = {}\nexport const NitroModules = { createHybridObject: () => native }\n',
  )
  // Node wants the extensions that Metro and TypeScript add themselves.
  const index = readFileSync(join(src, 'index.ts'), 'utf8')
    .replace("'react-native-nitro-modules'", "'./nitro.js'")
    .replace("'./codec'", "'./codec.ts'")
  writeFileSync(join(dir, 'index.ts'), index)
  writeFileSync(join(dir, 'codec.ts'), readFileSync(join(src, 'codec.ts')))
  const nitro = await import(pathToFileURL(join(dir, 'nitro.js')).href)
  Object.assign(nitro.native, native)
  return import(pathToFileURL(join(dir, 'index.ts')).href)
}

/** Reproducible, unlike Math.random (mulberry32). */
export function random(seed: number): (below: number) => number {
  return (below) => {
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 2 ** 32) * below)
  }
}
