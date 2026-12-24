import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseConfig } from '../src/config.ts'
import { isBuffered, parseInterface } from '../src/interface.ts'
import { buildModel } from '../src/model.ts'
import { camelCase } from '../src/names.ts'
import { fn, helloConfig, helloInterface } from './helpers.ts'

const refuses = (run: () => unknown, ...expected: string[]): void => {
  assert.throws(run, (e: Error) => {
    assert.equal(e.name, 'UserError')
    for (const part of expected) assert.ok(e.message.includes(part), `"${part}" is not in:\n${e.message}`)
    return true
  })
}
const refusesConfig = (changes: Record<string, unknown>, ...expected: string[]): void =>
  refuses(() => parseConfig(helloConfig(changes)), 'blood-rn.json is invalid', ...expected)
const refusesFns = (functions: Record<string, unknown>[], ...expected: string[]): void =>
  refuses(() => parseInterface(helloInterface(functions)), 'interface.json is invalid', ...expected)

test('config: defaults', () => {
  const config = parseConfig(helloConfig())
  assert.equal(config.rtPrefix, 'bhello_rt')
  assert.equal(config.headerName, 'bhello.h')
  assert.equal(config.cxxNamespace, 'blood')
  assert.deepEqual(config.outputs, {
    exports: 'blood/exports.blood',
    spec: 'src/specs/Hello.nitro.ts',
    index: 'src/index.ts',
    nitroJson: 'nitro.json',
    cppHeader: 'cpp/HybridHello.hpp',
    cppSource: 'cpp/HybridHello.cpp',
    cppBridge: 'cpp/BloodBridge.hpp',
  })
})

test('config: every problem is reported at once', () => {
  refusesConfig(
    { moduleName: 'hello', service: 'Hello', prefix: undefined, prefx: 'bhello' },
    'unknown key "prefx"',
    'moduleName: expected a PascalCase name like "Hello", got "hello"',
    'service: expected a full Blood path like "blood_hello.Hello", got "Hello"',
    'prefix: missing',
  )
})

test('config: not an object', () => {
  refuses(() => parseConfig([]), 'expected an object, got []')
})

test('config: reserved names', () => {
  refusesConfig({ prefix: 'blood' }, 'prefix: "blood" clashes')
  refusesConfig({ rtPrefix: 'bhello' }, 'rtPrefix: must differ from prefix')
  refusesConfig({ rtPrefix: 'bhello_' }, 'rtPrefix: expected at most 32 letters')
  refusesConfig({ prefix: 'a'.repeat(30) }, 'rtPrefix: expected at most 32 letters')
  refusesConfig({ moduleName: 'HybridObject' }, 'moduleName: "HybridObject" is reserved')
  refusesConfig({ moduleName: 'Default' }, 'moduleName: "Default" is reserved')
  refusesConfig({ headerName: 'include/bhello.h' }, 'headerName: expected a file name like "bhello.h"')
  refusesConfig({ cxxNamespace: 'acme.nitro' }, 'cxxNamespace: "nitro" is reserved')
})

test('config: output paths', () => {
  refusesConfig({ outputs: { index: '../index.ts' } }, 'outputs.index: must stay inside')
  refusesConfig({ outputs: { index: '/index.ts' } }, 'outputs.index: must stay inside')
  refusesConfig({ outputs: { spec: 'src/Hello.ts' } }, 'outputs.spec: must end with .nitro.ts')
  refusesConfig({ outputs: { index: './nitro.json' } }, 'outputs.nitroJson: same file as outputs.index')
  refusesConfig({ outputs: { cppHeader: 'cpp/Hello.hpp' } }, 'outputs.cppHeader: must be named HybridHello.hpp')
  refusesConfig({ outputs: { cpp: 'cpp' } }, 'outputs: unknown key "cpp"')
  refusesConfig({ outputs: { index: 'src/../../index.ts' } }, 'outputs.index: must stay inside')
  for (const index of ["src/it's.ts", 'src/"x".ts', 'my src/index.ts', 'src/index.ts\n', 'src\\index.ts', 'src/\u00e9.ts', '']) {
    refusesConfig({ outputs: { index } }, 'outputs.index: expected a relative path of letters, digits and')
  }
  refusesConfig({ bloodDir: 'my blood' }, 'bloodDir: expected a relative path of letters, digits and')
  const { index } = parseConfig(helloConfig({ outputs: { index: 'src/@acme/a+b-c_1/../index.ts' } })).outputs
  assert.equal(index, 'src/@acme/index.ts')
})

test('config: outputs must not overwrite the inputs', () => {
  refusesConfig({ outputs: { nitroJson: 'blood-rn.json' } }, 'outputs.nitroJson: would overwrite the input file blood-rn.json')
  refusesConfig({ outputs: { index: 'src/../interface.json' } }, 'outputs.index: would overwrite the input file interface.json')
  const parse = (nitroJson: string, outDir: string) => () =>
    parseConfig(helloConfig({ outputs: { nitroJson } }), { config: 'app/rn.json', interface: 'api/hello.json', outDir })
  refuses(parse('rn.json', 'app'), 'app/rn.json is invalid', 'outputs.nitroJson: would overwrite the input file app/rn.json')
  refuses(parse('api/hello.json', '.'), 'outputs.nitroJson: would overwrite the input file api/hello.json')
  assert.doesNotThrow(parse('rn.json', 'out'))
})

test('interface: the hello module', () => {
  const { functions } = parseInterface(helloInterface())
  const buffered = functions.filter(isBuffered).map((f) => f.name)
  assert.deepEqual(buffered, ['greet', 'reverse', 'checked_div'])
})

test('interface: a function that returns nothing is buffered only when it can fail', () => {
  const [a, b] = parseInterface(helloInterface([fn('a'), fn('b', { fails: ['Oops'] })])).functions
  assert.equal(a && isBuffered(a), false)
  assert.equal(b && isBuffered(b), true)
})

test('interface: version', () => {
  refuses(() => parseInterface({ version: 2, functions: 'whatever' }), 'version: expected 1, got 2')
})

test('interface: unknown types and keys', () => {
  refusesFns([fn('f', { returns: 'i64' })], 'function f: returns: unsupported type "i64" (supported: i8 ')
  refusesFns([fn('f', { params: [{ name: 'a', type: 'void' }] })], 'function f: parameter a: unsupported type "void"')
  refusesFns([fn('f', { params: [{ name: 'a', type: 'toString' }] })], 'unsupported type "toString"')
  refusesFns([fn('f', { doc: '' })], 'unknown key "doc"')
  refusesFns([fn('f', { async: true })], 'async is not supported yet')
  refusesFns([fn('f', { fails: ['A', 'A'] })], 'fails lists the same error twice')
  refusesFns([], 'the service has no operations')
})

test('interface: names that would break the generated code', () => {
  refusesFns([fn('rn_read')], 'reserved for the bridge')
  refusesFns([fn('to_string')], '"toString" is a member of every Nitro object')
  refusesFns([fn('register_hybrids')], '"registerHybrids" is a member of every Nitro object')
  refusesFns([fn('get_prototype')], '"getPrototype" is a member of every Nitro object')
  refusesFns([fn('delete')], '"delete" is a keyword')
  refusesFns([fn('errno')], '"errno" is a keyword')
  refusesFns([fn('f', { params: [{ name: 'default', type: 'i32' }] })], '"default" is a keyword')
})

test('interface: camelCase collisions', () => {
  refusesFns([fn('get_1'), fn('get1')], '"get_1" and "get1" both become "get1" in JavaScript')
  refusesFns([fn('get_user'), fn('getUser')], '"get_user" and "getUser" both become "getUser"')
  refusesFns([fn('f'), fn('f')], '"f" and "f" both become "f"')
  const params = [{ name: 'a_b', type: 'i32' }, { name: 'a__b', type: 'i32' }]
  refusesFns([fn('f', { params })], 'function f: params: "a_b" and "a__b" both become "aB"')
})

test('camelCase', () => {
  const names = ['add', 'is_even', 'fnv1a', 'utf_8_len', 'a__b', 'type_', '_hidden']
  assert.deepEqual(names.map(camelCase), ['add', 'isEven', 'fnv1a', 'utf8Len', 'aB', 'type', '_hidden'])
})

test('model: the interface must belong to the configured service', () => {
  const iface = parseInterface(helloInterface())
  refuses(() => buildModel(parseConfig(helloConfig({ service: 'blood_hello.Bye' })), iface), 'describes "Hello"')
})

test('model: symbols of the Blood runtime', () => {
  const iface = parseInterface(helloInterface([fn('rt_info')]))
  refuses(() => buildModel(parseConfig(helloConfig()), iface), 'bhello_rt_info clashes with rtPrefix')
})

test('model: parameters that hide a Blood package', () => {
  const build = (name: string, layer: string) => () =>
    buildModel(
      parseConfig(helloConfig({ layer })),
      parseInterface(helloInterface([fn('greet', { params: [{ name, type: 'str' }], returns: 'str' })])),
    )
  for (const name of ['rn', 'blood_hello', 'live_layers']) {
    refuses(build(name, 'live_layers.Hello'), `function greet: parameter "${name}" hides the Blood package "${name}"`)
  }
  assert.doesNotThrow(build('hello', 'live_layers.Hello'))
})

import { symlinkSync, mkdtempSync, writeFileSync as wf } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as pjoin } from 'node:path'
import { sameFile } from '../src/config.ts'
import test2 from 'node:test'
import assert2 from 'node:assert/strict'

test2('sameFile sees through symlinks and rejects different files', () => {
  const dir = mkdtempSync(pjoin(process.env['TMPDIR'] ?? tmpdir(), 'samefile-'))
  wf(pjoin(dir, 'a.json'), '{}')
  wf(pjoin(dir, 'b.json'), '{}')
  symlinkSync(pjoin(dir, 'a.json'), pjoin(dir, 'link.json'))
  assert2.equal(sameFile(pjoin(dir, 'a.json'), pjoin(dir, 'link.json')), true)
  assert2.equal(sameFile(pjoin(dir, 'a.json'), pjoin(dir, 'b.json')), false)
})
