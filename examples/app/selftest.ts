import { hello, BloodError, BloodTrap, type Color } from 'blood-hello'
import { NitroModules, type HybridObject } from 'react-native-nitro-modules'

interface RawHello extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  sumAll(xs: ArrayBuffer): bigint
}

/** The main types, the errors and a trap through the real native module. packages/cli/test/native.test.ts has every type. */
export function runSelfTest(): string[] {
  const out: string[] = []
  let failed = 0
  const check = (name: string, ok: boolean, detail = '') => {
    if (!ok) failed++
    out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' ' + detail.split('\n')[0].slice(0, 120) : ''}`)
  }
  const thrown = (fn: () => unknown): unknown => {
    try {
      fn()
    } catch (e) {
      return e
    }
    return undefined
  }
  const bytes = (b: ArrayBuffer) => Array.from(new Uint8Array(b))

  check('add', hello.add(40, 2) === 42)
  check('isEven', hello.isEven(4) === true && hello.isEven(3) === false)
  check('greet', hello.greet('World') === 'Hello, World!')
  check('greet utf8', hello.greet('héllo ✓ 日本') === 'Hello, héllo ✓ 日本!')
  check('greet empty', hello.greet('') === 'Hello, !')
  const src = new Uint8Array([1, 2, 3, 250]).buffer
  check('reverse', bytes(hello.reverse(src)).join() === '250,3,2,1')
  check('reverse empty', hello.reverse(new ArrayBuffer(0)).byteLength === 0)
  const big = new Uint8Array(5000)
  for (let i = 0; i < big.length; i++) big[i] = i & 255
  const rev = new Uint8Array(hello.reverse(big.buffer))
  check('reverse 5000 (large result path)', rev.length === 5000 && rev[0] === big[4999] && rev[4999] === big[0])
  check('checkedDiv', hello.checkedDiv(10, 2) === 5)
  const e1 = thrown(() => hello.checkedDiv(1, 0))
  check('checkedDiv by zero -> BloodError', e1 instanceof BloodError && e1.type === 'DivByZero', String(e1))
  const e2 = thrown(() => hello.add(2147483647, 1))
  check('add overflow -> BloodTrap', e2 instanceof BloodTrap, String(e2))
  check('recovers after trap', hello.add(1, 2) === 3)
  const e3 = thrown(() => hello.add(1.5, 1))
  check('non-integer rejected', e3 instanceof Error && !(e3 instanceof BloodTrap), String(e3))
  check('fnv1a', hello.fnv1a(new Uint8Array([97]).buffer) === 3826002220)

  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const mid = hello.midpoint({ x: 1, y: -2.5, label: 'hé' }, { x: 3, y: 2.5, label: '🩸' })
  check('midpoint', same(mid, { x: 2, y: 0, label: 'hé-🩸' }), JSON.stringify(mid))
  const long = 'é🩸'.repeat(1000)
  const longMid = hello.midpoint({ x: 0, y: 0, label: long }, { x: 0, y: 0, label: '\ud800' })
  check('midpoint long label, lone surrogate', longMid.label === `${long}-\ufffd`)
  check('sumAll', hello.sumAll([1, -1, 300]) === 300n)
  check('sumAll empty', hello.sumAll([]) === 0n)
  const min = -2147483648
  check('sumAll beyond 32 bits', hello.sumAll([min, min, min]) === -6442450944n)
  check('evens', same(hello.evens([1, 2, -4, 0, 300]), [2, -4, 0, 300]) && same(hello.evens([1]), []))
  const many = Array.from({ length: 5000 }, (_, i) => i - 2500)
  check('evens 5000', same(hello.evens(many), many.filter((x) => x % 2 === 0)))
  const names = ['Ada', '', 'Zoë', 'Zoltan']
  check('findName found', hello.findName(names, 'Zo') === 'Zoë')
  check('findName undefined', hello.findName(names, 'x') === undefined)
  check('findName empty string', hello.findName([''], '') === '')
  const colors: Color[] = ['Red', 'Green', 'Blue']
  check('nextColor', same(colors.map((c) => hello.nextColor(c)), ['Green', 'Blue', 'Red']))
  check('bigMul', hello.bigMul(-3000000000n, 3n) === -9000000000n)
  const i64Min = -9223372036854775808n
  check('bigMul i64 minimum', hello.bigMul(i64Min, 1n) === i64Min)
  const e4 = thrown(() => hello.bigMul(9223372036854775807n, 2n))
  check('bigMul overflow -> BloodError', e4 instanceof BloodError && e4.type === 'Overflow', String(e4))
  const e5 = thrown(() => hello.bigMul(9223372036854775808n, 1n))
  check('bigint above i64 rejected', e5 instanceof Error && !(e5 instanceof BloodError), String(e5))
  const e6 = thrown(() => hello.sumAll([0.5]))
  check('non-integer in a list rejected', e6 instanceof TypeError, String(e6))
  const e7 = thrown(() => hello.nextColor('Pink' as Color))
  check('unknown variant rejected', e7 instanceof TypeError, String(e7))
  // The typed wrapper cannot send malformed bytes, so call the native object under it.
  const raw = NitroModules.createHybridObject<RawHello>('Hello')
  const e8 = thrown(() => raw.sumAll(new ArrayBuffer(0)))
  check('malformed bytes -> BadArgument', String(e8).includes('[blood:BadArgument]'), String(e8))
  check('recovers after malformed bytes', hello.sumAll([7]) === 7n)
  out.unshift(failed === 0 ? 'SELFTEST OK' : `SELFTEST FAILED (${failed})`)
  console.log('SELFTEST_RESULT\n' + out.join('\n'))
  return out
}
