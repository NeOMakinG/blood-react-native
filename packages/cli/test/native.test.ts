/** The generated files with the real tools: Blood, nitrogen, a C++ compiler, and the headers of Nitro and JSI. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { camelCase } from '../src/names.ts'
import { FIXTURES, HELLO_MODULE, importWrapper, PACKAGE, random, tempDir } from './helpers.ts'

const CXX = process.env['CXX'] ?? 'g++'
const CXXFLAGS = ['-std=c++20', '-Wall', '-Wextra', '-Werror', ...(process.env['CXXFLAGS']?.split(' ') ?? [])]
const NODE_MODULES = join(HELLO_MODULE, 'node_modules')
const JSI = join(NODE_MODULES, 'react-native/ReactCommon/jsi')
const NITRO_STUB = join(HELLO_MODULE, 'tests/nitro-stub')
/** Comes with Node, except in some Linux packages. */
const NODE_HEADERS = join(dirname(process.execPath), '../include/node')

function missingTool(): string | undefined {
  for (const [command, flag] of [['blood', '--version'], [CXX, '--version']] as const) {
    if (spawnSync(command, [flag]).status !== 0) return `needs \`${command}\` on PATH`
  }
  if (!existsSync(join(NODE_HEADERS, 'node_api.h'))) return 'needs the headers of Node'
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

/** Builds the module in `source` from its two hand-written files, and its extra hybrids. */
function build(t: TestContext, source: string, names: { rtPrefix: string; header: string; include: string }): Project {
  const dir = tempDir(t)
  for (const file of ['blood-rn.json', 'blood/main.blood', 'bench']) {
    if (existsSync(join(source, file))) cpSync(join(source, file), join(dir, file), { recursive: true })
  }
  symlinkSync(NODE_MODULES, join(dir, 'node_modules'))
  run(dir, process.execPath, join(PACKAGE, 'dist/cli.js'), 'all', '--platform', 'host')
  const { rtPrefix, header, include } = names
  assert.ok(existsSync(join(dir, 'cpp', header)), 'the C header, next to BloodBridge.hpp')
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

/**
 * Loads the module into this process: the generated TypeScript, on the generated glue, on the Blood
 * library. Only Nitro itself is replaced, by fixtures/addon.hpp.
 */
async function load(t: TestContext, { dir, includes }: Project, className: string, glue: string) {
  const { module, functions } = JSON.parse(readFileSync(join(dir, 'interface.json'), 'utf8')) as {
    module: string
    functions: { name: string }[]
  }
  const methods = functions.map(({ name }) => camelCase(name))
  writeFileSync(
    join(dir, 'build/addon.cpp'),
    `#include "${basename(className.replaceAll('::', '/'))}.hpp"
#include "addon.hpp"
void ${className}Spec::loadHybridMethods() {}
NAPI_MODULE_INIT() {
${methods.map((name) => `  addon::define<&${className}::${name}>(env, exports, "${module}.${name}");\n`).join('')}  return exports;
}
`,
  )
  const link = process.platform === 'darwin' ? ['-undefined', 'dynamic_lookup'] : []
  run(
    dir, CXX, ...CXXFLAGS, '-shared', '-fPIC', ...includes, `-I${NITRO_STUB}`, `-I${FIXTURES}`, '-isystem', NODE_HEADERS,
    // Absolute, because Node opens the addon from another directory.
    'build/addon.cpp', glue, join(dir, 'build/libmodule.so'), ...link, '-o', 'build/addon.node',
  )
  const native = createRequire(import.meta.url)(join(dir, 'build/addon.node')) as Record<string, (...args: any[]) => any>
  return { native, wrapper: await importWrapper(t, join(dir, 'src'), native) }
}

test('hello: compiles with the headers of Nitro and JSI, and runs', options, async (t) => {
  const project = build(t, HELLO_MODULE, { rtPrefix: 'bhello_rt', header: 'bhello.h', include: 'cpp' })
  const { dir, includes } = project
  const nitro = nitroHeaders(dir)
  for (const file of ['cpp/HybridHello.cpp', 'bench/HybridBench.cpp']) {
    run(dir, CXX, '-fsyntax-only', ...CXXFLAGS, ...includes, ...nitro, file)
  }
  const output = run(dir, 'sh', join(HELLO_MODULE, 'tests/run.sh'), dir)
  assert.match(output, /all checks passed/)

  const { native, wrapper } = await load(t, project, 'margelo::nitro::blood::HybridHello', 'cpp/HybridHello.cpp')
  const { hello, BloodError, BloodTrap } = wrapper
  assert.equal(hello.add(40, 2), 42)
  assert.equal(hello.greet('Zoë \u{1FA78}'), 'Hello, Zoë \u{1FA78}!')
  assert.throws(() => hello.checkedDiv(1, 0), (e) => e instanceof BloodError && (e as { type?: string }).type === 'DivByZero')
  assert.throws(() => hello.add(2147483647, 1), BloodTrap)

  assert.deepEqual(hello.midpoint({ x: 1, y: -2.5, label: 'hi' }, { x: 3, y: 2.5, label: '' }), { x: 2, y: 0, label: 'hi-' })
  // Larger than the first buffer of the glue, with characters of 1 to 4 bytes.
  const label = 'aé€\u{1FA78}'.repeat(5000)
  assert.equal(hello.midpoint({ x: 0, y: 0, label }, { x: 0, y: 0, label }).label, `${label}-${label}`)
  assert.equal(hello.midpoint({ x: 0, y: 0, label: 'a\ud800b' }, { x: 0, y: 0, label: '' }).label, 'a\ufffdb-')
  assert.equal(hello.sumAll([]), 0n)
  assert.equal(hello.sumAll([-2147483648, -2147483648, -2147483648]), -6442450944n)
  const many = Array.from({ length: 10000 }, (_, i) => i * 7919 - 40000000)
  assert.equal(hello.sumAll(many), many.reduce((sum, x) => sum + BigInt(x), 0n))
  assert.deepEqual(hello.evens(many), many.filter((x) => x % 2 === 0))
  assert.deepEqual(hello.evens([1]), [])
  assert.equal(hello.findName(['Ada', '', 'Zoë', 'Zoltan'], 'Zo'), 'Zoë')
  assert.equal(hello.findName(['Ada', ''], 'Zo'), undefined)
  assert.equal(hello.findName([''], ''), '')
  assert.deepEqual(['Red', 'Green', 'Blue'].map(hello.nextColor), ['Green', 'Blue', 'Red'])
  assert.equal(hello.bigMul(-3000000000n, 3n), -9000000000n)
  assert.equal(hello.bigMul(-(2n ** 63n), 1n), -(2n ** 63n))
  assert.throws(() => hello.bigMul(2n ** 62n, 2n), { name: 'BloodError', type: 'Overflow', message: 'Overflow {}' })

  // The wrapper only sends valid bytes, so these go around it.
  const malformed = (bytes: number[]) => () => native['sumAll']?.(new Uint8Array(bytes).buffer)
  assert.throws(malformed([]), { message: 'Hello.sumAll(...): [blood:BadArgument] parameter `xs` is malformed at byte 0 of 0' })
  assert.throws(malformed([3, 2]), /\[blood:BadArgument\] parameter `xs` is malformed at byte 2 of 2$/)
  assert.throws(malformed([1, 2, 9]), /\[blood:BadArgument\] parameter `xs` is malformed at byte 2 of 3$/)
  const bad = await importWrapper(t, join(dir, 'src'), { sumAll: malformed([1, 0x80, 0]) })
  assert.throws(() => bad.hello.sumAll([0]), (e) => e instanceof bad.BloodError && (e as { type?: string }).type === 'BadArgument')
  assert.equal(hello.sumAll([1, -1, 300]), 300n)
})

test('every type, with custom names and paths: compiles and runs', options, async (t) => {
  const source = join(FIXTURES, 'types')
  const project = build(t, source, { rtPrefix: 'types_runtime', header: 'types-c.h', include: 'native' })
  const { dir, includes } = project
  const glue = 'native/src/HybridTypes.cpp'
  run(dir, CXX, '-fsyntax-only', ...CXXFLAGS, ...includes, ...nitroHeaders(dir), glue)
  run(
    dir, CXX, ...CXXFLAGS, ...includes, `-I${NITRO_STUB}`,
    join(source, 'types_test.cpp'), glue, 'build/libmodule.so', `-Wl,-rpath,${join(dir, 'build')}`, '-o', 'build/types_test',
  )
  assert.match(run(dir, join(dir, 'build/types_test')), /all checks passed/)
  // The generated TypeScript, with the strict options of the hello module.
  run(dir, join(NODE_MODULES, '.bin/tsc'), '--noEmit')

  const { types, BloodError } = (await load(t, project, 'margelo::nitro::acme::types::HybridTypes', glue)).wrapper
  for (const value of [-(2n ** 63n), 2n ** 63n - 1n, -1n]) {
    assert.equal(types.echoI64(value), value)
    assert.equal(types.tryI64(value, false), value)
  }
  assert.equal(types.echoU64(2n ** 64n - 1n), 2n ** 64n - 1n)
  assert.throws(() => types.echoU64(-1n), /bigint out of range/)
  // An f32 parameter and an f32 in a packed list round the same way: like Math.fround, to an infinity beyond the range.
  for (const value of [1e300, -1e300, NaN, 3.4028235e38, 3.4028235677973362e38, 3.4028235677973366e38, 0.1, -0]) {
    assert.equal(types.echoF32(value), Math.fround(value))
    assert.equal(types.tryF32(value, false), Math.fround(value))
    assert.equal(types.sumF32([value]), Math.fround(value) + 0)
  }

  const rand = random(3)
  const list = <T>(below: number, make: () => T): T[] => Array.from({ length: rand(below) }, make)
  const maybe = <T>(make: () => T): T | undefined => (rand(2) ? make() : undefined)
  const pick = <T>(...items: T[]): T => items[rand(items.length)] as T
  const i32 = () => pick(-2147483648, 2147483647, 0, rand(2 ** 31))
  const u64 = () => pick(0n, 2n ** 64n - 1n, BigInt(rand(2 ** 31)) ** 2n)
  const text = () => list(40, () => pick('a', '\0', 'é', '€', '\u{1FA78}')).join('')
  const data = () => new Uint8Array(list(300, () => rand(256))).buffer
  const inner = () => ({ flag: rand(2) === 1, big: u64(), maybe: maybe(() => pick(-(2n ** 63n), 2n ** 63n - 1n, -300n)) })
  const level = () => pick('Low', 'high', 'MID_1')
  const everything = () => ({
    anI8: rand(256) - 128, anI16: rand(65536) - 32768, anI32: i32(), anI64: pick(-(2n ** 63n), 2n ** 63n - 1n, 1n),
    aU8: rand(256), aU16: rand(65536), aU32: pick(4294967295, 0, rand(2 ** 32)), aU64: u64(),
    anF32: pick(0.5, -Infinity, Math.fround(0.1)), anF64: pick(0.1, -0, 5e-324, rand(2 ** 32) / 3),
    aBool: rand(2) === 1, text: text(), data: data(),
    inner: inner(), level: level(),
    inners: list(5, inner), levels: list(5, level), names: list(5, () => maybe(text)), grid: list(4, () => list(4, i32)),
    maybeList: maybe(() => list(5, u64)), maybeInner: maybe(inner), maybeData: maybe(data),
    default: rand(256),
  })
  for (let round = 0; round < 300; round++) {
    const value = everything()
    assert.deepEqual(types.echoEverything(value), value)
    assert.deepEqual(types.tryEverything(value, false), value)
    const values = list(20, everything)
    assert.deepEqual(types.echoList(values), values)
  }
  assert.equal(types.echoOption(undefined), undefined)
  const value = { ...everything(), text: 'no' }
  assert.deepEqual(types.echoOption(value), value)
  assert.throws(() => types.tryEverything(value, true), (e) => {
    assert.ok(e instanceof BloodError)
    assert.equal((e as Error).message, 'Refused { reason: no }')
    return true
  })
  assert.throws(() => types.echoEverything({ ...value, inners: [{ ...inner(), big: 1 }] }), {
    message: 'Inner.big: expected a bigint from 0 to 18446744073709551615',
  })

  assert.deepEqual(['Low', 'high', 'MID_1'].map((l) => types.levelName(l, '!')), ['low!', 'high!', 'mid!'])
  assert.equal(types.allTrue([true, true], new ArrayBuffer(3), 5n), true)
  assert.equal(types.allTrue([true, false], new ArrayBuffer(3), 5n), false)
  assert.equal(types.sumF32([0.5, 0.25]), 0.75)
  assert.throws(() => types.allTrue([true], new Uint8Array(3), 5n), { name: 'TypeError', message: /^data: expected an ArrayBuffer, not a view/ })
  assert.throws(() => types.tryBytes('text', false), { name: 'TypeError', message: 'data: expected an ArrayBuffer' })
  assert.throws(() => types.describe(1, '', 2, undefined, true, 0.5), { name: 'TypeError', message: 'd: expected an ArrayBuffer' })
  // Nitro reads the message of an exception as a C string, and so does addon.hpp.
  for (const text of ['a\0b', '\0', '\0\0é\0', '\\', '\\0', '\\\0', 'C:\\new\\0', `${'x'.repeat(300)}\0\\end`]) {
    assert.equal(types.tryStr(text, false), text)
    assert.throws(() => types.tryStr(text, true), { name: 'BloodError', type: 'Refused', message: `Refused { reason: ${text} }` })
  }
  assert.deepEqual(types.firstData([new Uint8Array([7, 8]).buffer]), new Uint8Array([7, 8]).buffer)
  assert.equal(types.checkList([1, 2]), undefined)
  assert.throws(() => types.checkList([1, 2, 3]), { type: 'Refused', message: 'Refused { reason: 3 items }' })
  assert.equal(types.dropList([1, 2, 3]), undefined)
})
