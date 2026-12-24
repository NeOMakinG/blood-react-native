/** The generated files with the real tools: Blood, nitrogen, a C++ compiler, and the headers of Nitro and JSI. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, globSync, mkdirSync, symlinkSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { FIXTURES, HELLO_MODULE, PACKAGE, tempDir } from './helpers.ts'

const CXX = process.env['CXX'] ?? 'g++'
const CXXFLAGS = ['-std=c++20', '-Wall', '-Wextra', '-Werror', ...(process.env['CXXFLAGS']?.split(' ') ?? [])]
const NODE_MODULES = join(HELLO_MODULE, 'node_modules')
const JSI = join(NODE_MODULES, 'react-native/ReactCommon/jsi')

function missingTool(): string | undefined {
  for (const [command, flag] of [['blood', '--version'], [CXX, '--version']] as const) {
    if (spawnSync(command, [flag]).status !== 0) return `needs \`${command}\` on PATH`
  }
  return existsSync(JSI) ? undefined : 'needs `npm ci` in examples/hello-module (nitrogen, and the headers of Nitro and JSI)'
}
const missing = missingTool()
// CI has everything, so there a skip would hide a broken setup.
if (missing !== undefined && process.env['CI'] !== undefined) throw new Error(missing)
const options = { skip: missing ?? false }

function run(cwd: string, command: string, ...args: string[]): string {
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: 'utf8' })
  assert.equal(status, 0, `${command} ${args.join(' ')}\n${error?.message ?? ''}${stdout}${stderr}`)
  return stdout
}

interface Project {
  dir: string
  /** Include flags for the glue: generated headers, except those of Nitro itself. */
  includes: string[]
}

/** Copies the module in `source` and builds it as its author would: extract, generate, nitrogen, blood build. */
function build(t: TestContext, source: string, names: { rtPrefix: string; header: string; include: string }): Project {
  const dir = tempDir(t)
  for (const file of ['blood-rn.json', 'blood/main.blood', 'blood/package.blood', 'blood/workspace.blood']) {
    cpSync(join(source, file), join(dir, file))
  }
  for (const file of ['package.blood', 'module.blood', 'stash.blood', 'rn_stash.c']) {
    cpSync(join(PACKAGE, '../../blood/rn', file), join(dir, 'blood/rn', file))
  }
  for (const file of ['package.json', 'tsconfig.json']) cpSync(join(HELLO_MODULE, file), join(dir, file))
  symlinkSync(NODE_MODULES, join(dir, 'node_modules'))

  const cli = join(PACKAGE, 'dist/cli.js')
  run(dir, process.execPath, cli, 'extract')
  run(dir, process.execPath, cli, 'generate')
  run(dir, join(NODE_MODULES, '.bin/nitrogen'))
  const { rtPrefix, header, include } = names
  mkdirSync(join(dir, 'build'))
  run(
    join(dir, 'blood'), 'blood', 'build', '.', '--emit', 'cdylib', '--rt-prefix', rtPrefix,
    '--emit-header', join(dir, 'build', header), '-o', join(dir, 'build/libmodule.so'),
  )
  return { dir, includes: ['build', 'nitrogen/generated/shared/c++', include].map((path) => `-I${join(dir, path)}`) }
}

/** Nitro's own build puts its headers in one directory, as `<NitroModules/HybridObject.hpp>`. */
function nitroHeaders(dir: string): string[] {
  const flat = join(dir, 'include/NitroModules')
  mkdirSync(flat, { recursive: true })
  const headers = globSync(join(NODE_MODULES, 'react-native-nitro-modules/cpp/**/*.hpp'))
  for (const header of headers) symlinkSync(resolve(header), join(flat, basename(header)))
  return ['-isystem', join(dir, 'include'), '-isystem', JSI]
}

test('hello: compiles with the headers of Nitro and JSI, and runs', options, (t) => {
  const { dir, includes } = build(t, HELLO_MODULE, { rtPrefix: 'bhello_rt', header: 'bhello.h', include: 'cpp' })
  run(dir, CXX, '-fsyntax-only', ...CXXFLAGS, ...includes, ...nitroHeaders(dir), 'cpp/HybridHello.cpp')
  const output = run(dir, 'sh', join(HELLO_MODULE, 'tests/run.sh'), dir)
  assert.match(output, /all checks passed/)
})

test('every type, with custom names and paths: compiles and runs', options, (t) => {
  const source = join(FIXTURES, 'types')
  const { dir, includes } = build(t, source, { rtPrefix: 'types_runtime', header: 'types-c.h', include: 'native' })
  const glue = 'native/src/HybridTypes.cpp'
  run(dir, CXX, '-fsyntax-only', ...CXXFLAGS, ...includes, ...nitroHeaders(dir), glue)
  run(
    dir, CXX, ...CXXFLAGS, ...includes, `-I${join(HELLO_MODULE, 'tests/nitro-stub')}`,
    join(source, 'types_test.cpp'), glue, 'build/libmodule.so', `-Wl,-rpath,${join(dir, 'build')}`, '-o', 'build/types_test',
  )
  assert.match(run(dir, join(dir, 'build/types_test')), /all checks passed/)
})
