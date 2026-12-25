import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseConfig } from '../src/config.ts'
import { generate } from '../src/generate.ts'
import { parseInterface } from '../src/interface.ts'
import { fn, GOLDEN, goldenFile, HELLO_MODULE, helloConfig, helloInterface, importWrapper } from './helpers.ts'

const files = (config: unknown, iface: unknown): Map<string, string> =>
  new Map(generate(parseConfig(config), parseInterface(iface)).map((f) => [f.path, f.content]))

// Update with: node test/update-golden.ts
for (const [path, content] of files(helloConfig(), helloInterface())) {
  test(`golden: ${path}`, () => {
    assert.equal(content, readFileSync(goldenFile(path), 'utf8'))
  })
}

test('the hello module has the current output', () => {
  const json = (file: string): unknown => JSON.parse(readFileSync(join(HELLO_MODULE, file), 'utf8'))
  for (const [path, content] of files(json('blood-rn.json'), json('interface.json'))) {
    assert.equal(readFileSync(join(HELLO_MODULE, path), 'utf8'), content, `${path}: run blood-rn generate there`)
  }
})

test('functions that return nothing, custom paths and dotted namespaces', () => {
  const config = helloConfig({
    cxxNamespace: 'acme.hello',
    outputs: { spec: 'src/Hello.nitro.ts', index: 'src/index.ts' },
  })
  const params = [{ name: 'user_id', type: 'u32' }]
  const out = files(config, helloInterface([fn('log', { params }), fn('save', { params, fails: ['A', 'B'] })]))
  const exports = out.get('blood/exports.blood') ?? ''
  assert.ok(exports.includes('pub fn log(user_id: u32) { provide { blood_hello.Hello.Live } {'))
  assert.ok(exports.includes('pub fn save(user_id: u32, mut rn_out: [u8]) -> u64 {'))
  assert.ok(out.get('src/Hello.nitro.ts')?.includes('  log(userId: number): void\n'))
  const index = out.get('src/index.ts') ?? ''
  assert.ok(index.includes("from './Hello.nitro'"))
  assert.ok(index.includes('  /** Throws BloodError: A, B. */\n  save(userId: number): void {\n    try {\n      $native.save(userId)\n'))
  assert.deepEqual(JSON.parse(out.get('nitro.json') ?? '').cxxNamespace, ['acme', 'hello'])
  const glue = out.get('cpp/HybridHello.cpp') ?? ''
  assert.ok(glue.includes('namespace margelo::nitro::acme::hello {'))
  assert.ok(!glue.includes('ArrayBuffer'))
  assert.ok(!out.has('src/codec.ts') && !index.includes('codec'), 'nothing is packed')
  assert.ok(!index.includes('$buffer'), 'no bytes to check')
})

test('64-bit integers, nested types, and types that cross only one way', () => {
  const named = (name: string) => ({ kind: 'named', name })
  const list = (of: unknown) => ({ kind: 'list', of })
  const types = [
    { name: 'Level', kind: 'enum', variants: ['low', 'High'] },
    { name: 'In', kind: 'struct', fields: [{ name: 'my_level', type: { kind: 'option', of: named('Level') } }] },
    { name: 'Out', kind: 'struct', fields: [{ name: 'data', type: 'bytes' }] },
  ]
  const functions = [
    fn('size', { returns: 'u64' }),
    fn('swap', { params: [{ name: 'ins', type: list(named('In')) }], returns: list({ kind: 'option', of: named('Out') }) }),
  ]
  const out = files(
    helloConfig({ outputs: { codec: 'src/blood/packed.ts' } }), { ...(helloInterface(functions) as object), types },
  )
  assert.ok(out.has('src/blood/packed.ts'))
  const spec = out.get('src/specs/Hello.nitro.ts') ?? ''
  assert.ok(spec.includes("import type { HybridObject, UInt64 } from 'react-native-nitro-modules'"))
  assert.ok(spec.includes('  size(): UInt64\n  swap(ins: ArrayBuffer): ArrayBuffer\n'))
  const index = out.get('src/index.ts') ?? ''
  assert.ok(index.includes("from './blood/packed'"))
  assert.ok(index.includes("export type Level = 'low' | 'High'\n"))
  assert.ok(index.includes('export interface In {\n  myLevel: Level | undefined\n}\n'))
  assert.ok(index.includes('  size(): bigint {'))
  assert.ok(index.includes('  swap(ins: In[]): (Out | undefined)[] {'))
  assert.ok(index.includes('function $writeIn(') && !index.includes('function $readIn('))
  assert.ok(index.includes('function $readOut(') && !index.includes('function $writeOut('))
  const glue = out.get('cpp/HybridHello.cpp') ?? ''
  assert.ok(glue.includes('uint64_t HybridHello::size() {\n  const auto rn_result = ::bhello_size();\n  rn::checkTrap();\n  return rn_result;\n'))
})

test('the generated index.ts turns glue messages into typed errors', async (t) => {
  let glueMessage = ''
  const { hello, BloodError, BloodTrap } = await importWrapper(t, join(GOLDEN, 'src'), {
    add: (a: number, b: number) => a + b,
    checkedDiv: () => { throw new Error(glueMessage) },
  })
  const thrown = (message: string): Error & { type?: string; code?: number } => {
    glueMessage = message
    try {
      hello.checkedDiv(1, 0)
    } catch (e) {
      return e as Error
    }
    throw new assert.AssertionError({ message: 'checkedDiv did not throw' })
  }

  assert.equal(hello.add(40, 2), 42)

  for (const nitroPrefix of ['', 'Hello.checkedDiv(...): ']) {
    const error = thrown(`${nitroPrefix}[blood:DivByZero] cannot divide\nby [zero]`)
    assert.ok(error instanceof BloodError && error instanceof Error)
    assert.equal(error.type, 'DivByZero')
    assert.equal(error.message, 'cannot divide\nby [zero]')

    const trap = thrown(`${nitroPrefix}[blood-trap:3] integer overflow`)
    assert.ok(trap instanceof BloodTrap)
    assert.equal(trap.code, 3)
    assert.equal(trap.message, 'integer overflow')
  }

  // The glue escapes NUL and backslash, because Nitro reads the message as a C string.
  assert.equal(thrown('Hello.checkedDiv(...): [blood:DivByZero] a\\0b \\\\0 \\\\\\0 c:\\\\n\\\\').message, 'a\0b \\0 \\\0 c:\\n\\')
  assert.equal(thrown('[blood-trap:3] a\\0b\\\\').message, 'a\0b\\')

  const other = thrown('Hello.checkedDiv(...): a: expected a 32-bit integer, not [blood:X] y')
  assert.equal(other.constructor, Error)
  assert.equal(other.message, glueMessage)
})

test('the generated index.ts passes only real ArrayBuffers to Nitro, which does not check them in release builds', async (t) => {
  const passed: unknown[] = []
  const { hello, BloodError } = await importWrapper(t, join(GOLDEN, 'src'), {
    fnv1a: (data: unknown) => passed.push(data),
    reverse: (data: unknown) => passed.push(data),
  })
  const view = new Uint8Array([1, 2, 3])
  const refuses = (value: unknown, message: string) => {
    for (const call of [() => hello.fnv1a(value), () => hello.reverse(value)]) {
      assert.throws(call, (e) => {
        assert.ok(e instanceof TypeError && !(e instanceof BloodError))
        assert.equal(e.message, message)
        return true
      })
    }
  }
  for (const value of [view, view.subarray(1), new Float64Array(2), Buffer.from('abc'), new DataView(view.buffer)]) {
    refuses(value, 'data: expected an ArrayBuffer, not a view of one: pass view.buffer, or a copy if the view is only a part of it')
  }
  const inherits = Object.create(ArrayBuffer.prototype) as unknown
  const pretends = { byteLength: 3, constructor: ArrayBuffer, [Symbol.toStringTag]: 'ArrayBuffer' }
  const others = [undefined, null, 'text', '', 3, 3n, true, {}, [1, 2], () => 1, inherits, pretends, new SharedArrayBuffer(3)]
  for (const value of others) refuses(value, 'data: expected an ArrayBuffer')
  assert.deepEqual(passed, [], 'Nitro got none of them')

  for (const value of [view.buffer, new ArrayBuffer(0)]) {
    hello.fnv1a(value)
    hello.reverse(value)
    assert.deepEqual(passed.splice(0).map((p) => p === value), [true, true], 'the same object, not a copy')
  }
})

test('every bytes parameter is checked, under its JS name', () => {
  const params = ['raw_data', 'n', 'key'].map((name) => ({ name, type: name === 'n' ? 'u32' : 'bytes' }))
  const index = files(helloConfig(), helloInterface([fn('mix', { params })])).get('src/index.ts') ?? ''
  assert.ok(index.includes("$native.mix($buffer(rawData, 'rawData'), n, $buffer(key, 'key'))"))
})
