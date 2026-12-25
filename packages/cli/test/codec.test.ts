/** The generated codec.ts, and index.ts on top of it. */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseConfig } from '../src/config.ts'
import { generate } from '../src/generate.ts'
import { parseInterface } from '../src/interface.ts'
import { pack, Reader, unpack, Writer } from './golden/src/codec.ts'
import { fn, GOLDEN, helloConfig, helloInterface, importWrapper, random, tempDir } from './helpers.ts'

type Write = (w: Writer) => void
type Read = (r: Reader) => unknown

const buffer = (bytes: Iterable<number>): ArrayBuffer => new Uint8Array(bytes).buffer
const hex = (bytes: ArrayBuffer): string => Buffer.from(bytes).toString('hex')
const fromHex = (text: string): ArrayBuffer => buffer(Buffer.from(text.replaceAll(' ', ''), 'hex'))

const numbers = ['i8', 'i16', 'i32', 'u8', 'u16', 'u32', 'f32', 'f64'] as const
const bigints = ['i64', 'u64'] as const
const RANGES = {
  i8: [-128, 127], i16: [-32768, 32767], i32: [-2147483648, 2147483647],
  u8: [0, 255], u16: [0, 65535], u32: [0, 4294967295],
} as const
const RANGES_64 = { i64: [-(2n ** 63n), 2n ** 63n - 1n], u64: [0n, 2n ** 64n - 1n] } as const

test('codec: the bytes of docs/interface-schema.md', () => {
  const i32s = (items: number[]): Write => (w) => w.list(items, 'x', (item) => w.i32(item, 'x'))
  const strs = (items: string[]): Write => (w) => w.list(items, 'x', (item) => w.str(item, 'x'))
  const maybe = (value?: string): Write => (w) => w.option(value, (some) => w.str(some, 'x'))
  const readI32s: Read = (r) => r.list(() => r.i32())
  const readStrs: Read = (r) => r.list(() => r.str())
  const readMaybe: Read = (r) => r.option(() => r.str())
  const vectors: [bytes: string, value: unknown, Write, Read][] = [
    ['ac 02', 300, (w) => w.u16(300, 'x'), (r) => r.u16()],
    ['00', 0, (w) => w.i32(0, 'x'), (r) => r.i32()],
    ['01', -1, (w) => w.i32(-1, 'x'), (r) => r.i32()],
    ['02', 1, (w) => w.i32(1, 'x'), (r) => r.i32()],
    ['d8 04', 300, (w) => w.i32(300, 'x'), (r) => r.i32()],
    ['ff ff ff ff 0f', -2147483648, (w) => w.i32(-2147483648, 'x'), (r) => r.i32()],
    ['ff ff ff ff 0f', 4294967295, (w) => w.u32(4294967295, 'x'), (r) => r.u32()],
    ['fe ff ff ff ff ff ff ff ff 01', 2n ** 63n - 1n, (w) => w.i64(2n ** 63n - 1n, 'x'), (r) => r.i64()],
    ['ff ff ff ff ff ff ff ff ff 01', -(2n ** 63n), (w) => w.i64(-(2n ** 63n), 'x'), (r) => r.i64()],
    ['ff ff ff ff ff ff ff ff ff 01', 2n ** 64n - 1n, (w) => w.u64(2n ** 64n - 1n, 'x'), (r) => r.u64()],
    ['ff 01', -128, (w) => w.i8(-128, 'x'), (r) => r.i8()],
    ['ff', 255, (w) => w.u8(255, 'x'), (r) => r.u8()],
    ['01', true, (w) => w.bool(true, 'x'), (r) => r.bool()],
    ['00 00 20 c0', -2.5, (w) => w.f32(-2.5, 'x'), (r) => r.f32()],
    ['04 5a 6f c3 ab', 'Zoë', (w) => w.str('Zoë', 'x'), (r) => r.str()],
    ['00', [], i32s([]), readI32s],
    ['03 02 01 d8 04', [1, -1, 300], i32s([1, -1, 300]), readI32s],
    ['02 01 61 00', ['a', ''], strs(['a', '']), readStrs],
    ['00', undefined, maybe(), readMaybe],
    ['01 00', '', maybe(''), readMaybe],
    ['01 02 68 69', 'hi', maybe('hi'), readMaybe],
    ['02', 'Blue', (w) => w.variant('Blue', ['Red', 'Green', 'Blue'], 'x'), (r) => r.variant(['Red', 'Green', 'Blue'])],
    ['03 01 02 03', buffer([1, 2, 3]), (w) => w.blob(buffer([1, 2, 3]), 'x'), (r) => r.blob()],
  ]
  for (const [bytes, value, write, read] of vectors) {
    assert.equal(hex(pack(write)), bytes.replaceAll(' ', ''))
    assert.deepEqual(unpack(fromHex(bytes), read), value)
  }
})

/** The bytes in examples/hello-module/blood/ctest/hello_test.c, which checks them against Blood. */
test('hello: the vectors of ctest/hello_test.c', async (t) => {
  let received: string[] = []
  let answer = ''
  const native = (...args: unknown[]) => {
    received = args.map((arg) => (arg instanceof ArrayBuffer ? hex(arg) : String(arg)))
    return fromHex(answer)
  }
  const { hello } = await importWrapper(t, join(GOLDEN, 'src'), {
    midpoint: native, sumAll: (xs: ArrayBuffer) => (native(xs), 300n), evens: native, findName: native, nextColor: native,
  })
  const A = '000000000000f03f 00000000000004c0 02 6869'
  const B = '0000000000000840 0000000000000440 00'
  const check = (call: () => unknown, args: string[], result: string, value: unknown): void => {
    answer = result
    assert.deepEqual(call(), value)
    assert.deepEqual(received, args.map((arg) => arg.replaceAll(' ', '')))
  }

  const a = { x: 1, y: -2.5, label: 'hi' }
  const b = { x: 3, y: 2.5, label: '' }
  check(() => hello.midpoint(a, b), [A, B], '0000000000000040 0000000000000000 03 68692d', { x: 2, y: 0, label: 'hi-' })
  const long = 'q'.repeat(300)
  check(
    () => hello.midpoint({ ...a, label: long }, { ...b, label: long }),
    [`${A.slice(0, 34)} ac02 ${'71'.repeat(300)}`, `${B.slice(0, 34)} ac02 ${'71'.repeat(300)}`],
    `0000000000000040 0000000000000000 d904 ${'71'.repeat(300)}2d${'71'.repeat(300)}`,
    { x: 2, y: 0, label: `${long}-${long}` },
  )
  check(() => hello.sumAll([1, -1, 300]), ['03 02 01 d8 04'], '', 300n)
  check(() => hello.sumAll([]), ['00'], '', 300n)
  const min = -2147483648
  check(() => hello.sumAll([min, min, min]), ['03 ffffffff0f ffffffff0f ffffffff0f'], '', 300n)
  check(() => hello.evens([1, 2, -4, 0, 300]), ['05 02 04 07 00 d8 04'], '04 04 07 00 d8 04', [2, -4, 0, 300])
  const names = ['Ada', '', 'Zoë', 'Zoltan']
  const packed = '04 03 416461 00 04 5a6fc3ab 06 5a6f6c74616e'
  check(() => hello.findName(names, 'Zo'), [packed, 'Zo'], '01 04 5a6fc3ab', 'Zoë')
  check(() => hello.findName(names, 'x'), [packed, 'x'], '00', undefined)
  check(() => hello.findName(names, ''), [packed, ''], '01 00', '')
  check(() => hello.nextColor('Red'), ['00'], '01', 'Green')
  check(() => hello.nextColor('Green'), ['01'], '02', 'Blue')
  check(() => hello.nextColor('Blue'), ['02'], '00', 'Red')

  assert.throws(() => hello.midpoint({ x: 1, label: '' }, b), { name: 'TypeError', message: 'Point.y: expected a number' })
  assert.throws(() => hello.sumAll([1, 0.5]), {
    name: 'TypeError', message: 'xs[]: expected an integer from -2147483648 to 2147483647',
  })
  assert.throws(() => hello.nextColor('red'), { name: 'TypeError', message: 'c: expected one of Red, Green, Blue' })
  answer = '03'
  assert.throws(() => hello.nextColor('Red'), /unexpected result at byte 1 of 1: the Blood library does not match/)
})

test('structs: only objects, also if every field is optional', async (t) => {
  const named = (name: string) => ({ kind: 'named', name })
  const option = (of: unknown) => ({ kind: 'option', of })
  const types = [
    { name: 'Filter', kind: 'struct', fields: [{ name: 'min_age', type: option('i32') }, { name: 'name', type: option('str') }] },
    { name: 'Query', kind: 'struct', fields: [{ name: 'filter', type: named('Filter') }] },
  ]
  const one = (type: unknown) => ({ params: [{ name: 'arg', type }] })
  const functions = [
    fn('find', one(named('Filter'))), fn('find_all', one({ kind: 'list', of: named('Filter') })),
    fn('find_maybe', one(option(named('Filter')))), fn('query', one(named('Query'))),
  ]
  const dir = tempDir(t)
  mkdirSync(join(dir, 'src'))
  for (const { path, content } of generate(
    parseConfig(helloConfig()), parseInterface({ ...(helloInterface(functions) as object), types }),
  )) {
    if (path === 'src/index.ts' || path === 'src/codec.ts') writeFileSync(join(dir, path), content)
  }
  let sent = ''
  const native = (arg: ArrayBuffer): void => { sent = hex(arg) }
  const { hello } = await importWrapper(t, join(dir, 'src'), { find: native, findAll: native, findMaybe: native, query: native })
  const sends = (call: () => void, bytes: string): void => {
    call()
    assert.equal(sent, bytes)
  }

  sends(() => hello.find({}), '0000')
  sends(() => hello.find({ minAge: 1 }), '010200')
  sends(() => hello.findAll([{}, {}]), '0200000000')
  sends(() => hello.findMaybe(undefined), '00')
  sends(() => hello.query({ filter: {} }), '0000')
  sent = ''
  for (const bad of [5, 0, 'text', '', true, 1n, Symbol('s'), null, [], [{}], () => {}]) {
    const refuses = (call: () => void, name: string): void =>
      assert.throws(call, { name: 'TypeError', message: `${name}: expected an object` })
    refuses(() => hello.find(bad), 'arg')
    refuses(() => hello.findAll([{}, bad]), 'arg[]')
    refuses(() => hello.findMaybe(bad), 'arg')
    refuses(() => hello.query({ filter: bad }), 'Query.filter')
  }
  assert.throws(() => hello.find(undefined), { name: 'TypeError', message: 'arg: expected an object' })
  assert.throws(() => hello.query({}), { name: 'TypeError', message: 'Query.filter: expected an object' })
  assert.equal(sent, '', 'nothing reached the native code')
})

/** A type to test with: makes values, writes and reads them. */
interface Codec {
  make: () => unknown
  write: (w: Writer, value: any) => void
  read: (r: Reader) => unknown
}

const VARIANTS = Array.from({ length: 200 }, (_, i) => `V${i}`)

function randomCodec(rand: (below: number) => number, depth: number): Codec {
  const kinds = [...numbers, ...bigints, 'bool', 'str', 'blob', 'variant', ...(depth > 0 ? ['list', 'option', 'struct'] : [])]
  const kind = kinds[rand(kinds.length)] as string
  /** Values of every size, so varints of every length. */
  const bits = (max: number): bigint => {
    let value = 0n
    for (let left = rand(max + 1); left > 0; left--) value = (value << 1n) | BigInt(rand(2))
    return value
  }
  switch (kind) {
    case 'f32':
      return { make: () => Math.fround((rand(2 ** 31) - 2 ** 30) / 1024), write: (w, v) => w.f32(v, ''), read: (r) => r.f32() }
    case 'f64':
      return {
        make: () => [rand(2 ** 31) / 7, -0, Infinity, NaN, 5e-324, Number.MAX_VALUE][rand(6)],
        write: (w, v) => w.f64(v, ''), read: (r) => r.f64(),
      }
    case 'i64':
      return { make: () => bits(63) * (rand(2) ? 1n : -1n), write: (w, v) => w.i64(v, ''), read: (r) => r.i64() }
    case 'u64':
      return { make: () => bits(64), write: (w, v) => w.u64(v, ''), read: (r) => r.u64() }
    case 'bool':
      return { make: () => rand(2) === 1, write: (w, v) => w.bool(v, ''), read: (r) => r.bool() }
    case 'str':
      return {
        make: () => Array.from({ length: rand(200) }, () => ['a', '\0', 'é', 'ü', '€', '￿', '🩸', '\u{10ffff}'][rand(8)]).join(''),
        write: (w, v) => w.str(v, ''), read: (r) => r.str(),
      }
    case 'blob':
      return {
        make: () => buffer(Array.from({ length: rand(300) }, () => rand(256))),
        write: (w, v) => w.blob(v, ''), read: (r) => r.blob(),
      }
    case 'variant':
      return { make: () => VARIANTS[rand(200)], write: (w, v) => w.variant(v, VARIANTS, ''), read: (r) => r.variant(VARIANTS) }
    case 'list': {
      const of = randomCodec(rand, depth - 1)
      return {
        make: () => Array.from({ length: rand(8) }, of.make),
        write: (w, v) => w.list(v, '', (item) => of.write(w, item)), read: (r) => r.list(() => of.read(r)),
      }
    }
    case 'option': {
      const of = randomCodec(rand, 0)
      return {
        make: () => (rand(2) ? of.make() : undefined),
        write: (w, v) => w.option(v, (some) => of.write(w, some)), read: (r) => r.option(() => of.read(r)),
      }
    }
    case 'struct': {
      const fields = Array.from({ length: 1 + rand(5) }, () => randomCodec(rand, depth - 1))
      return {
        make: () => fields.map((f) => f.make()),
        write: (w, v) => fields.forEach((f, i) => f.write(w, v[i])), read: (r) => fields.map((f) => f.read(r)),
      }
    }
    default: {
      const type = kind as keyof typeof RANGES
      const [min, max] = RANGES[type]
      const make = (): number => {
        const value = Number(bits(Math.log2(max - min + 1)))
        return min === 0 ? value : value > max ? max - value : value
      }
      return { make, write: (w, v) => w[type](v, ''), read: (r) => r[type]() }
    }
  }
}

test('codec: random values of random types survive, and only as exactly one value', () => {
  const rand = random(1)
  for (let round = 0; round < 2000; round++) {
    const { make, write, read } = randomCodec(rand, 3)
    const value = make()
    const bytes = pack((w) => write(w, value))
    assert.deepEqual(unpack(bytes, read), value, `round ${round}`)
    if (bytes.byteLength > 0) assert.throws(() => unpack(bytes.slice(0, rand(bytes.byteLength)), read), `round ${round}: cut off`)
    assert.throws(() => unpack(buffer([...new Uint8Array(bytes), 0]), read), /unexpected result/, `round ${round}: too long`)
  }
})

test('codec: limits of the numbers', () => {
  for (const type of ['i8', 'i16', 'i32', 'u8', 'u16', 'u32'] as const) {
    const [min, max] = RANGES[type]
    for (const value of [min, max]) assert.equal(unpack(pack((w) => w[type](value, 'x')), (r) => r[type]()), value)
    for (const bad of [min - 1, max + 1, 0.5, NaN, Infinity, '1', 1n, null, undefined]) {
      assert.throws(() => pack((w) => w[type](bad as number, 'x')), {
        name: 'TypeError', message: `x: expected an integer from ${min} to ${max}`,
      })
    }
  }
  for (const type of bigints) {
    const [min, max] = RANGES_64[type]
    for (const value of [min, max, 0n, 2n ** 32n - 1n, 2n ** 32n, 2n ** 31n]) {
      assert.equal(unpack(pack((w) => w[type](value, 'x')), (r) => r[type]()), value)
    }
    for (const bad of [min - 1n, max + 1n, 1, '1', undefined]) {
      assert.throws(() => pack((w) => w[type](bad as bigint, 'x')), { message: `x: expected a bigint from ${min} to ${max}` })
    }
  }
})

test('codec: values of the wrong type', () => {
  const refuses = (write: (w: Writer, value: any) => void, values: unknown[], message: string): void => {
    for (const value of values) assert.throws(() => pack((w) => write(w, value)), { name: 'TypeError', message })
  }
  refuses((w, v) => w.bool(v, 'x'), [1, undefined, 'true'], 'x: expected a boolean')
  refuses((w, v) => w.f64(v, 'x'), ['1', undefined, 1n], 'x: expected a number')
  refuses((w, v) => w.f32(v, 'x'), ['1', undefined, 1n], 'x: expected a number')
  refuses((w, v) => w.str(v, 'x'), [1, undefined, null, ['a']], 'x: expected a string')
  refuses((w, v) => w.blob(v, 'x'), [new Uint8Array(1), 'a', undefined], 'x: expected an ArrayBuffer')
  refuses((w, v) => w.list(v, 'x', () => {}), ['abc', { length: 1 }, undefined], 'x: expected an array')
  refuses((w, v) => w.variant(v, ['A', 'B'], 'x'), ['a', 0, undefined, 'length'], 'x: expected one of A, B')
  // forEach would skip the hole, and write fewer items than the count says.
  refuses((w, v) => w.list(v, 'x', (item) => w.str(item as string, 'x[]')), [new Array(1)], 'x[]: expected a string')
})

test('codec: lengths have 32 bits', () => {
  // These only claim to be long: the check comes before anything is copied. Strings share it, but no
  // engine can make one that long.
  const blob = (byteLength: number) => Object.defineProperty(new ArrayBuffer(0), 'byteLength', { value: byteLength })
  const list = (length: number) => new Proxy([], { get: (_, key) => (key === 'length' ? length : undefined) })
  const reached = new Error('the first item')
  const first = (): never => { throw reached }
  for (const length of [2 ** 32, 2 ** 32 + 5, 2 ** 40]) {
    assert.throws(() => pack((w) => w.blob(blob(length), 'x')), { name: 'TypeError', message: 'x: expected at most 4294967295 bytes' })
    assert.throws(() => pack((w) => w.list(list(length), 'x', first)), {
      name: 'TypeError', message: 'x: expected at most 4294967295 items',
    })
  }
  assert.throws(() => pack((w) => w.list(list(2 ** 32 - 1), 'x', first)), reached)
})

test('codec: refuses the bytes that Blood refuses', () => {
  const refuses = (bytes: string, read: Read): void =>
    assert.throws(() => unpack(fromHex(bytes), read), /^Error: unexpected result at byte/, bytes)
  const u32: Read = (r) => r.u32()
  for (const bytes of ['', '80', '80 00', '81 80 00', '80 80 80 80 10', 'ff ff ff ff ff 0f', '01 02']) refuses(bytes, u32)
  const u64: Read = (r) => r.u64()
  for (const bytes of ['', '80 00', '80 80 80 80 80 80 80 80 80 02', 'ff ff ff ff ff ff ff ff ff 81 00']) refuses(bytes, u64)
  refuses('80 02', (r) => r.i8())
  refuses('80 80 04', (r) => r.i16())
  refuses('80 80 04', (r) => r.u16())
  refuses('02', (r) => r.bool())
  refuses('02 00', (r) => r.option(() => r.u8()))
  refuses('02', (r) => r.variant(['A', 'B']))
  refuses('ff ff ff ff 0f 61', (r) => r.str())
  refuses('ff ff ff ff 0f 61', (r) => r.blob())
  refuses('ff ff ff ff 0f 61', (r) => r.list(() => r.u8()))
  refuses('00 00 00', (r) => r.f32())
  refuses('00 00 00 00 00 00 00', (r) => r.f64())
})

test('codec: UTF-8 is that of TextEncoder and TextDecoder', () => {
  const rand = random(2)
  const encoder = new TextEncoder()
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  const encoded = (text: string) => pack((w) => w.str(text, 'x'))
  const withLength = (bytes: Uint8Array) => pack((w) => w.blob(buffer(bytes), 'x'))
  // Many surrogates, alone and in pairs.
  const units = [0x00, 0x41, 0x7f, 0x80, 0x7ff, 0x800, 0xd7ff, 0xd800, 0xd83e, 0xdbff, 0xdc00, 0xde78, 0xdfff, 0xe000, 0xfeff, 0xffff]
  // The edges of every rule about lead and continuation bytes.
  const edges = [0x00, 0x7f, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xe1, 0xed, 0xef, 0xf0, 0xf1, 0xf4, 0xf5, 0xff]
  for (let round = 0; round < 5000; round++) {
    const text = String.fromCharCode(...Array.from({ length: rand(12) }, () => units[rand(units.length)] as number))
    assert.deepEqual(encoded(text), withLength(encoder.encode(text)))
    assert.equal(unpack(encoded(text), (r) => r.str()), decoder.decode(encoder.encode(text)))
    const bytes = new Uint8Array(Array.from({ length: rand(12) }, () => edges[rand(edges.length)] as number))
    assert.equal(unpack(withLength(bytes), (r) => r.str()), decoder.decode(bytes), hex(bytes.buffer))
  }
})

test('codec: long strings, which are read in chunks', () => {
  const encoder = new TextEncoder()
  const survives = (text: string, what: string): void => {
    const bytes = pack((w) => w.str(text, 'x'))
    assert.deepEqual(bytes, pack((w) => w.blob(buffer(encoder.encode(text)), 'x')), what)
    // Not assert.equal, which would print all of it.
    assert.ok(unpack(bytes, (r) => r.str()) === text, what)
  }
  // Every kind of character on both sides of the end of a chunk.
  for (const character of ['a', 'é', '€', '🩸']) {
    for (let before = 4090; before <= 4100; before++) {
      survives('x'.repeat(before) + character.repeat(3) + 'y', `${character} after ${before}`)
    }
  }
  survives('a'.repeat(2 ** 20), '1 MiB of ASCII')
  survives('Zoë €5 🩸 '.repeat(2 ** 16), '1 MiB of everything')
})
