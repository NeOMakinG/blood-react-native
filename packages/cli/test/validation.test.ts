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
    codec: 'src/codec.ts',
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
  refusesConfig({ headerName: 'include/bhello.h' }, 'headerName: expected a file name like "bhello.h"')
  refusesConfig({ cxxNamespace: 'acme.nitro' }, 'cxxNamespace: "nitro" is reserved')
})

/** Declared, imported or used by the generated TypeScript. */
const GENERATED_CODE_NAMES = [
  'ArrayBuffer', 'BloodError', 'BloodTrap', 'Error', 'HybridObject', 'Int64', 'NitroModules', 'Number', 'Promise', 'UInt64',
]

test('config: module names that would break the generated code', () => {
  for (const moduleName of [...GENERATED_CODE_NAMES, 'Object', 'Record', 'Default', 'Undefined']) {
    refusesConfig({ moduleName }, `moduleName: "${moduleName}" is reserved`)
  }
  // The wrapper imports the names of codec.ts with a $.
  for (const moduleName of ['Reader', 'Writer', 'Pack', 'Unpack']) {
    assert.equal(parseConfig(helloConfig({ moduleName })).moduleName, moduleName)
  }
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

test('config: packaging defaults', () => {
  const config = parseConfig(helloConfig())
  assert.deepEqual(config.package, {
    name: 'blood-hello',
    version: '0.0.1',
    description: 'The Blood service blood_hello.Hello for React Native',
    license: 'UNLICENSED',
    author: undefined,
    homepage: undefined,
    private: true,
  })
  assert.equal(config.androidMinSdk, 28)
  assert.equal(config.iosDeploymentTarget, '17.0')
  assert.deepEqual([config.extraHybrids, config.handWritten], [[], []])
})

test('config: package', () => {
  const refusesPackage = (value: unknown, expected: string): void => refusesConfig({ package: value }, expected)
  refusesPackage([], 'package: expected an object, got []')
  refusesPackage({ main: 'x' }, 'package: unknown key "main"')
  for (const name of ['Hello', '../hello', 'a b', '@acme', '@acme/', '.hello', "it's", 'a'.repeat(215)]) {
    refusesPackage({ name }, 'package.name: expected an npm package name')
  }
  refusesPackage({ name: 'react-native' }, 'package.name: the module depends on "react-native" itself')
  for (const version of ['1.0', 'v1.0.0', '^1.0.0', '1.0.0"', '1.0.0\n']) {
    refusesPackage({ version }, 'package.version: expected a version like "1.2.3"')
  }
  refusesPackage({ version: '0.0.0' }, 'package.version: must be higher than 0.0.0')
  refusesPackage({ version: 1 }, 'package.version: expected')
  refusesPackage({ description: 'two\nlines' }, 'package.description: expected one line')
  refusesPackage({ license: 'MIT"' }, 'package.license: expected an SPDX license')
  refusesPackage({ author: '' }, 'package.author: expected one line')
  for (const homepage of ['example.com', 'javascript:x', 'https://a b', 'https://x/"']) {
    refusesPackage({ homepage }, 'package.homepage: expected an http(s) address')
  }
  refusesPackage({ private: 'no' }, 'package.private: expected true or false, got "no"')
  const { name, version, description } = parseConfig(
    helloConfig({ package: { name: '@acme/hello', version: '1.2.3-beta.1', description: 'It\'s "Zoë"' } }),
  ).package
  assert.deepEqual([name, version, description], ['@acme/hello', '1.2.3-beta.1', 'It\'s "Zoë"'])
})

test('config: platform versions', () => {
  for (const androidMinSdk of [27, 28.5, '28', null]) {
    // null counts as left out.
    if (androidMinSdk === null) assert.equal(parseConfig(helloConfig({ androidMinSdk })).androidMinSdk, 28)
    else refusesConfig({ androidMinSdk }, 'androidMinSdk: expected an API level from 28, got')
  }
  refusesConfig({ iosDeploymentTarget: '17' }, 'iosDeploymentTarget: expected an iOS version like "17.0"')
  for (const iosDeploymentTarget of ['16.4', '9.0']) {
    refusesConfig({ iosDeploymentTarget }, `iosDeploymentTarget: must be at least 17.0, got "${iosDeploymentTarget}"`)
  }
  assert.equal(parseConfig(helloConfig({ iosDeploymentTarget: '100.0' })).iosDeploymentTarget, '100.0')
})

test('config: names that Android, CMake or Kotlin take', () => {
  refusesConfig({ prefix: 'log' }, 'prefix: liblog.so clashes with a library of Android or React Native')
  refusesConfig({ iosModuleName: 'NitroModules' }, 'iosModuleName: "NitroModules" is reserved')
  refusesConfig({ iosModuleName: 'Hermes' }, 'iosModuleName: libHermes.so clashes')
  refusesConfig({ iosModuleName: 'install' }, 'iosModuleName: "install" is reserved by CMake')
  refusesConfig({ prefix: 'bloodhello' }, 'prefix: must differ from iosModuleName')
  refusesConfig({ androidNamespace: 'acme.val' }, 'androidNamespace: "val" is reserved')
  assert.equal(parseConfig(helloConfig({ cxxNamespace: 'acme.val' })).cxxNamespace, 'acme.val')
})

test('config: a directory is written in one way, and a file is not a directory', () => {
  const at = (bloodDir: string) => parseConfig(helloConfig({ bloodDir }))
  for (const dir of ['blood', 'blood/', './blood', './blood//', 'x/../blood/']) assert.deepEqual(at(dir), at('blood'), dir)
  for (const dir of ['.', './', 'blood/..']) assert.deepEqual([at(dir).bloodDir, at(dir).outputs.exports], ['.', 'exports.blood'], dir)
  refusesConfig({ outputs: { nitroJson: 'config/' } }, 'outputs.nitroJson: expected a file, got the directory "config/"')
  refusesConfig({ outputs: { index: './' } }, 'outputs.index: expected a file, got the directory "./"')
})

test('config: extraHybrids', () => {
  refusesConfig({ extraHybrids: 'cpp/HybridBench.cpp' }, 'extraHybrids: expected a list of paths')
  for (const file of ['cpp/Bench.cpp', 'cpp/HybridBench.hpp', 'cpp/Hybrid.cpp']) {
    refusesConfig({ extraHybrids: [file] }, `extraHybrids: expected a C++ file like "cpp/HybridCamera.cpp", got "${file}"`)
  }
  refusesConfig({ extraHybrids: ['../HybridBench.cpp'] }, 'extraHybrids: must stay inside')
  refusesConfig({ extraHybrids: ['a/HybridBench.cpp', 'b/HybridBench.cpp'] }, 'two hybrid objects named "Bench"')
  refusesConfig({ extraHybrids: ['bench/HybridHello.cpp'] }, 'two hybrid objects named "Hello"')
})

test('config: every file has one writer', () => {
  refusesConfig({ outputs: { index: 'Package.json' } }, 'outputs.index: package.json is another generated file')
  refusesConfig({ outputs: { cppSource: 'android/src/main/cpp/cpp-adapter.cpp' } }, 'outputs.cppSource: android/src')
  refusesConfig({ headerName: 'HybridHello.h', outputs: { codec: 'cpp/hybridhello.h' } }, 'headerName: same file as outputs.codec')
  refusesConfig({ extraHybrids: ['cpp/HybridBench.cpp'], outputs: { codec: 'cpp/HybridBench.hpp' } }, 'extraHybrids: same file')
  for (const directory of ['lib', 'nitrogen', 'node_modules']) {
    refusesConfig({ outputs: { index: `${directory}/index.ts` } }, 'outputs.index:', 'is in a directory that other tools write')
  }
  refusesConfig({ outputs: { exports: 'blood/.blood-rn/exports.blood' } }, 'outputs.exports:', "is in the directory of the bridge's Blood library")
  refusesConfig({ handWritten: ['package.json', './package.json'] }, 'handWritten: has the same path twice')
  refuses(
    () => parseConfig(helloConfig(), { config: 'package.json', interface: 'interface.json', outDir: '.' }),
    'package.json would overwrite the input file package.json',
  )
})

test('interface: the hello module', () => {
  const { functions, types } = parseInterface(helloInterface())
  const buffered = functions.filter(isBuffered).map((f) => f.name)
  assert.deepEqual(buffered, [
    'greet', 'reverse', 'checked_div', 'midpoint', 'sum_all', 'evens', 'find_name', 'next_color', 'big_mul',
  ])
  assert.deepEqual(types.map((t) => [t.name, t.kind]), [['Point', 'struct'], ['Color', 'enum']])
})

test('interface: a function that returns nothing is buffered only when it can fail', () => {
  const [a, b] = parseInterface(helloInterface([fn('a'), fn('b', { fails: ['Oops'] })])).functions
  assert.equal(a && isBuffered(a), false)
  assert.equal(b && isBuffered(b), true)
})

test('interface: a packed parameter makes a function buffered', () => {
  const list = { kind: 'list', of: 'i32' }
  const [a, b] = parseInterface(
    helloInterface([
      fn('a', { params: [{ name: 'x', type: 'i64' }], returns: 'u64' }),
      fn('b', { params: [{ name: 'x', type: list }] }),
    ]),
  ).functions
  assert.equal(a && isBuffered(a), false)
  assert.equal(b && isBuffered(b), true)
})

test('interface: versions', () => {
  refuses(() => parseInterface({ version: 3, functions: 'whatever' }), 'version: expected 1 or 2, got 3')
  refuses(() => parseInterface({}), 'version: expected 1 or 2, got nothing')

  const v1 = { version: 1, module: 'Hello', service: 'Hello', functions: [fn('f', { returns: 'i32' })] }
  assert.deepEqual(parseInterface(v1), {
    module: 'Hello', service: 'Hello', types: [], functions: [fn('f', { returns: 'i32' })].map(({ async: _, ...f }) => f),
  })
  refuses(() => parseInterface({ ...v1, types: [] }), 'unknown key "types"')
  for (const type of ['i64', 'u64', { kind: 'list', of: 'i32' }]) {
    refuses(
      () => parseInterface({ ...v1, functions: [fn('f', { returns: type })] }),
      'function f: returns: unsupported type', '(supported: i8 i16 i32 u8 u16 u32 f32 f64 bool str bytes void)',
    )
  }
  refuses(() => parseInterface({ ...v1, version: 2 }), 'types: ')
})

test('interface: type expressions', () => {
  const returns = (type: unknown, ...expected: string[]): void => refusesFns([fn('f', { returns: type })], ...expected)
  const option = (of: unknown) => ({ kind: 'option', of })
  const list = (of: unknown) => ({ kind: 'list', of })
  returns({ kind: 'map', of: 'i32' }, 'function f: returns: unsupported kind "map" (supported: list option named)')
  returns({ of: 'i32' }, 'unsupported kind nothing')
  returns(list('void'), 'function f: returns: list item: unsupported type "void"')
  returns(list('u8'), 'a list of u8 must be "bytes"')
  returns(list(undefined), 'list item: unsupported type nothing')
  returns({ ...list('i32'), size: 3 }, 'unknown key "size"')
  returns(option(option('i32')), 'an option directly in an option is not supported')
  returns({ kind: 'named', name: 'Nope' }, 'type "Nope" is not in types, or comes after this use')
  returns({ kind: 'named' }, 'function f: returns: name: missing')
  assert.doesNotThrow(() => parseInterface(helloInterface([fn('f', { returns: option(list(option('u8'))) })])))
})

test('interface: types', () => {
  const field = (name: string, type: unknown) => ({ name, type })
  const struct = (name: string, ...fields: unknown[]) => ({ name, kind: 'struct', fields })
  const refusesTypes = (types: unknown, ...expected: string[]): void =>
    refuses(() => parseInterface({ ...(helloInterface([fn('f')]) as object), types }), ...expected)
  const x = field('x', 'i32')
  refusesTypes({}, 'types: expected an array')
  refusesTypes([struct('A')], 'type A: a struct needs fields')
  refusesTypes([{ name: 'A', kind: 'enum', variants: [] }], 'type A: an enum needs variants')
  refusesTypes([{ name: 'A', kind: 'enum', variants: ['X', 'X'] }], 'type A: variants lists the same name twice')
  refusesTypes([{ name: 'A', kind: 'enum', variants: ["it's"] }], 'type A: variants[0]: expected a variant name')
  refusesTypes([{ name: 'A', kind: 'enum', fields: [] }], 'unknown key "fields"')
  refusesTypes([{ name: 'A', kind: 'union', fields: [] }], 'type A: unsupported kind "union" (supported: struct enum)')
  refusesTypes([struct('A', x), struct('A', x)], 'type A: declared twice')
  refusesTypes([struct('A', field('get_x', 'i32'), field('getX', 'i32'))], '"get_x" and "getX" both become "getX"')
  refusesTypes([struct('A', field('x', 'void'))], 'type A: field x: unsupported type "void"')
  const named = (name: string) => ({ kind: 'named', name })
  refusesTypes([struct('A', field('b', named('B'))), struct('B', x)], 'type A: field b: type "B" is not in types, or comes after')
  refusesTypes([struct('A', field('a', { kind: 'option', of: named('A') }))], 'type "A" is not in types, or comes after')
  for (const name of [...GENERATED_CODE_NAMES, 'string', 'undefined', 'delete', 'keyof']) {
    const message = `type ${name}: "${name}" already means something else in the generated TypeScript`
    refusesTypes([struct(name, x)], message)
    refusesTypes([{ name, kind: 'enum', variants: ['X'] }], message)
  }
  // The wrapper imports the names of codec.ts and the Nitro spec with a $.
  const free = ['Reader', 'Writer', 'pack', 'unpack', 'Hello', 'hello', 'Record']
  const { types } = parseInterface({ ...(helloInterface([fn('f')]) as object), types: free.map((name) => struct(name, x)) })
  assert.deepEqual(types.map((type) => type.name), free)
  // Keywords are fine as keys of an object.
  assert.doesNotThrow(() =>
    parseInterface({ ...(helloInterface([fn('f')]) as object), types: [struct('A', field('default', 'i32'))] }),
  )
})

test('interface: unknown types and keys', () => {
  refusesFns([fn('f', { returns: 'i128' })], 'function f: returns: unsupported type "i128" (supported: i8 ')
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
