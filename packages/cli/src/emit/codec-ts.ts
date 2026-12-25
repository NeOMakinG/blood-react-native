import { HEADER } from './header.ts'

/**
 * `codec.ts`: writes and reads packed values, the same for every module. Text is converted here
 * because Hermes does not have both TextEncoder and TextDecoder.
 */
export function emitCodecTs(): string {
  return `${HEADER}// Packed values: the encoding of Blood's \`bind.Pack\`. Strings are UTF-8, integers varints.

const I64_MIN = -0x8000000000000000n
const I64_MAX = 0x7fffffffffffffffn
const U64_MAX = 0xffffffffffffffffn

/** The bytes that \`write\` writes. */
export function pack(write: (writer: Writer) => void): ArrayBuffer {
  const writer = new Writer()
  write(writer)
  return writer.finish()
}

/** The value that \`read\` reads, which must be all of \`buffer\`. */
export function unpack<T>(buffer: ArrayBuffer, read: (reader: Reader) => T): T {
  const reader = new Reader(buffer)
  const value = read(reader)
  reader.finish()
  return value
}

function expected(name: string, what: string): TypeError {
  return new TypeError(\`\${name}: expected \${what}\`)
}

/** The code point at \`at\`. UTF-8 has no lone surrogates: they become U+FFFD. */
function codePoint(text: string, at: number): number {
  const code = text.codePointAt(at) as number
  return code >= 0xd800 && code <= 0xdfff ? 0xfffd : code
}

/** Each method checks its value, because JS code can pass anything. \`name\` is for the error. */
export class Writer {
  private buffer = new ArrayBuffer(128)
  private bytes = new Uint8Array(this.buffer)
  private view = new DataView(this.buffer)
  private size = 0

  finish(): ArrayBuffer {
    return this.buffer.slice(0, this.size)
  }

  bool(value: boolean, name: string): void {
    if (typeof value !== 'boolean') throw expected(name, 'a boolean')
    this.byte(value ? 1 : 0)
  }

  u8(value: number, name: string): void {
    this.byte(this.integer(value, 0, 0xff, name))
  }

  u16(value: number, name: string): void {
    this.varint(this.integer(value, 0, 0xffff, name))
  }

  u32(value: number, name: string): void {
    this.varint(this.integer(value, 0, 0xffffffff, name))
  }

  u64(value: bigint, name: string): void {
    this.varint64(this.bigint(value, 0n, U64_MAX, name))
  }

  i8(value: number, name: string): void {
    this.zigzag(this.integer(value, -0x80, 0x7f, name))
  }

  i16(value: number, name: string): void {
    this.zigzag(this.integer(value, -0x8000, 0x7fff, name))
  }

  i32(value: number, name: string): void {
    this.zigzag(this.integer(value, -0x80000000, 0x7fffffff, name))
  }

  i64(value: bigint, name: string): void {
    this.bigint(value, I64_MIN, I64_MAX, name)
    this.varint64(value < 0n ? -2n * value - 1n : 2n * value)
  }

  f32(value: number, name: string): void {
    if (typeof value !== 'number') throw expected(name, 'a number')
    this.reserve(4)
    this.view.setFloat32(this.size, value, true)
    this.size += 4
  }

  f64(value: number, name: string): void {
    if (typeof value !== 'number') throw expected(name, 'a number')
    this.reserve(8)
    this.view.setFloat64(this.size, value, true)
    this.size += 8
  }

  str(value: string, name: string): void {
    if (typeof value !== 'string') throw expected(name, 'a string')
    let length = 0
    for (let i = 0; i < value.length; i++) {
      const code = codePoint(value, i)
      length += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
      if (code >= 0x10000) i++
    }
    this.length(length, 'bytes', name)
    this.reserve(length)
    for (let i = 0; i < value.length; i++) {
      const code = codePoint(value, i)
      if (code < 0x80) {
        this.bytes[this.size++] = code
        continue
      }
      if (code < 0x800) {
        this.bytes[this.size++] = 0xc0 | (code >> 6)
      } else {
        if (code < 0x10000) {
          this.bytes[this.size++] = 0xe0 | (code >> 12)
        } else {
          this.bytes[this.size++] = 0xf0 | (code >> 18)
          this.bytes[this.size++] = 0x80 | ((code >> 12) & 0x3f)
          i++
        }
        this.bytes[this.size++] = 0x80 | ((code >> 6) & 0x3f)
      }
      this.bytes[this.size++] = 0x80 | (code & 0x3f)
    }
  }

  blob(value: ArrayBuffer, name: string): void {
    if (!(value instanceof ArrayBuffer)) throw expected(name, 'an ArrayBuffer')
    this.length(value.byteLength, 'bytes', name)
    this.reserve(value.byteLength)
    this.bytes.set(new Uint8Array(value), this.size)
    this.size += value.byteLength
  }

  list<T>(items: readonly T[], name: string, write: (item: T) => void): void {
    if (!Array.isArray(items)) throw expected(name, 'an array')
    this.length(items.length, 'items', name)
    for (let i = 0; i < items.length; i++) write(items[i] as T)
  }

  option<T>(value: T | undefined, write: (value: T) => void): void {
    this.byte(value === undefined ? 0 : 1)
    if (value !== undefined) write(value)
  }

  variant<T extends string>(value: T, variants: readonly T[], name: string): void {
    const index = variants.indexOf(value)
    if (index < 0) throw expected(name, \`one of \${variants.join(', ')}\`)
    this.varint(index)
  }

  /** Writes nothing, the fields follow. If all are optional, only this check refuses other values. */
  struct(value: object, name: string): void {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw expected(name, 'an object')
  }

  /** Lengths have 32 bits. A longer one would lose its upper bits, and shift everything after it. */
  private length(value: number, unit: string, name: string): void {
    if (value > 0xffffffff) throw expected(name, \`at most \${0xffffffff} \${unit}\`)
    this.varint(value)
  }

  private integer(value: number, min: number, max: number, name: string): number {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw expected(name, \`an integer from \${min} to \${max}\`)
    }
    return value
  }

  private bigint(value: bigint, min: bigint, max: bigint, name: string): bigint {
    if (typeof value !== 'bigint' || value < min || value > max) {
      throw expected(name, \`a bigint from \${min} to \${max}\`)
    }
    return value
  }

  private byte(value: number): void {
    this.reserve(1)
    this.bytes[this.size++] = value
  }

  /** Only for 32-bit values, as are the bit operations of JS. */
  private varint(value: number): void {
    for (; value > 0x7f; value >>>= 7) this.byte((value & 0x7f) | 0x80)
    this.byte(value)
  }

  private varint64(value: bigint): void {
    for (; value > 0xffffffffn; value >>= 7n) this.byte(Number(value & 0x7fn) | 0x80)
    this.varint(Number(value))
  }

  /** Small numbers become small unsigned ones: 0, -1, 1, -2 are 0, 1, 2, 3. */
  private zigzag(value: number): void {
    this.varint(((value << 1) ^ (value >> 31)) >>> 0)
  }

  private reserve(count: number): void {
    if (this.size + count <= this.bytes.length) return
    const old = this.bytes
    this.buffer = new ArrayBuffer(Math.max(2 * old.length, this.size + count))
    this.bytes = new Uint8Array(this.buffer)
    this.bytes.set(old)
    this.view = new DataView(this.buffer)
  }
}

/** Fails only when the Blood library does not match this code. */
export class Reader {
  private buffer: ArrayBuffer
  private bytes: Uint8Array
  private view: DataView
  private at = 0

  constructor(buffer: ArrayBuffer) {
    this.buffer = buffer
    this.bytes = new Uint8Array(buffer)
    this.view = new DataView(buffer)
  }

  finish(): void {
    if (this.at !== this.bytes.length) this.malformed()
  }

  bool(): boolean {
    return this.atMost(this.u8(), 1) === 1
  }

  u8(): number {
    return this.bytes[this.skip(1)] as number
  }

  u16(): number {
    return this.atMost(this.u32(), 0xffff)
  }

  u32(): number {
    let value = 0
    for (let scale = 1; scale <= 2 ** 28; scale *= 128) {
      const byte = this.u8()
      value += (byte & 0x7f) * scale
      if (byte < 0x80) {
        // A last byte of 0 would be a longer form than needed.
        if (byte === 0 && scale > 1) this.malformed()
        return this.atMost(value, 0xffffffff)
      }
    }
    return this.malformed()
  }

  u64(): bigint {
    let value = 0n
    for (let shift = 0n; shift < 70n; shift += 7n) {
      const byte = this.u8()
      value |= BigInt(byte & 0x7f) << shift
      if (byte < 0x80) {
        if ((byte === 0 && shift > 0n) || value > U64_MAX) this.malformed()
        return value
      }
    }
    return this.malformed()
  }

  i8(): number {
    const value = this.i32()
    return value < -0x80 || value > 0x7f ? this.malformed() : value
  }

  i16(): number {
    const value = this.i32()
    return value < -0x8000 || value > 0x7fff ? this.malformed() : value
  }

  i32(): number {
    const value = this.u32()
    return (value >>> 1) ^ -(value & 1)
  }

  i64(): bigint {
    const value = this.u64()
    return (value >> 1n) ^ -(value & 1n)
  }

  f32(): number {
    return this.view.getFloat32(this.skip(4), true)
  }

  f64(): number {
    return this.view.getFloat64(this.skip(8), true)
  }

  /** Replaces invalid UTF-8 with U+FFFD, one for each longest part of a sequence, as TextDecoder does. */
  str(): string {
    const { bytes } = this
    const length = this.u32()
    let at = this.skip(length)
    const end = this.at
    let text = ''
    // Many characters at once are several times faster than one by one, but too many arguments overflow the stack.
    let units: number[] = []
    while (at < end) {
      if (units.length >= 4096) {
        text += String.fromCharCode.apply(null, units)
        units = []
      }
      const lead = bytes[at++] as number
      if (lead < 0x80) {
        units.push(lead)
        continue
      }
      let left = lead >= 0xc2 && lead <= 0xdf ? 1 : lead >= 0xe0 && lead <= 0xef ? 2 : lead >= 0xf0 && lead <= 0xf4 ? 3 : 0
      let code = left === 0 ? 0xfffd : lead & (0x3f >> left)
      // The second byte is limited further: no overlong forms, no surrogates, nothing above U+10FFFF.
      let low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80
      let high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf
      for (; left > 0; left--) {
        const byte = at < end ? (bytes[at] as number) : 0
        if (byte < low || byte > high) {
          code = 0xfffd
          break
        }
        code = (code << 6) | (byte & 0x3f)
        at++
        low = 0x80
        high = 0xbf
      }
      if (code < 0x10000) units.push(code)
      else units.push(0xd7c0 + (code >> 10), 0xdc00 | (code & 0x3ff))
    }
    return text + String.fromCharCode.apply(null, units)
  }

  blob(): ArrayBuffer {
    const length = this.u32()
    const at = this.skip(length)
    return this.buffer.slice(at, at + length)
  }

  list<T>(read: () => T): T[] {
    const items: T[] = []
    for (let left = this.u32(); left > 0; left--) items.push(read())
    return items
  }

  option<T>(read: () => T): T | undefined {
    return this.atMost(this.u8(), 1) === 1 ? read() : undefined
  }

  variant<T extends string>(variants: readonly T[]): T {
    return variants[this.u32()] ?? this.malformed()
  }

  /** Moves past \`count\` bytes, and returns where they start. */
  private skip(count: number): number {
    const start = this.at
    if (count > this.bytes.length - start) this.malformed()
    this.at = start + count
    return start
  }

  private atMost(value: number, max: number): number {
    return value > max ? this.malformed() : value
  }

  private malformed(): never {
    throw new Error(
      \`unexpected result at byte \${this.at} of \${this.bytes.length}: the Blood library does not match this code\`,
    )
  }
}
`
}
