import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

export const PACKAGE = join(import.meta.dirname, '..')
export const FIXTURES = join(import.meta.dirname, 'fixtures')
export const GOLDEN = join(import.meta.dirname, 'golden')
export const HELLO_MODULE = join(PACKAGE, '../../examples/hello-module')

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
