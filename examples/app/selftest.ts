import { hello, BloodError, BloodTrap } from 'blood-hello'

/** Exercises every supported type and error path through the real native module. */
export function runSelfTest(): string[] {
  const out: string[] = []
  let failed = 0
  const check = (name: string, ok: boolean, detail = '') => {
    if (!ok) failed++
    out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' ' + detail : ''}`)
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
  out.unshift(failed === 0 ? 'SELFTEST OK' : `SELFTEST FAILED (${failed})`)
  console.log('SELFTEST_RESULT\n' + out.join('\n'))
  return out
}
