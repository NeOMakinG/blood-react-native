import { CrabyHello as hello } from 'craby-hello'

/** The checks of examples/app/selftest.ts, with the error checks changed to what craby provides. */
export function runSelfTest(): string[] {
  const out: string[] = []
  let failed = 0
  const check = (name: string, ok: boolean, detail = '') => {
    if (!ok) failed++
    out.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' ' + detail : ''}`)
  }
  const message = (fn: () => unknown): string => {
    try {
      fn()
    } catch (e) {
      return e instanceof Error ? e.message : `not an Error: ${String(e)}`
    }
    return 'did not throw'
  }
  const bytes = (b: ArrayBuffer) => Array.from(new Uint8Array(b))

  check('add', hello.add(40, 2) === 42)
  check('noop', hello.noop() === 0)
  check('isEven', hello.isEven(4) === true && hello.isEven(3) === false)
  check('greet', hello.greet('World') === 'Hello, World!')
  check('greet utf8', hello.greet('héllo ✓ 日本') === 'Hello, héllo ✓ 日本!')
  check('greet empty', hello.greet('') === 'Hello, !')
  check('reverse', bytes(hello.reverse(new Uint8Array([1, 2, 3, 250]).buffer)).join() === '250,3,2,1')
  check('reverse empty', hello.reverse(new ArrayBuffer(0)).byteLength === 0)
  const big = new Uint8Array(5000)
  for (let i = 0; i < big.length; i++) big[i] = i & 255
  const rev = new Uint8Array(hello.reverse(big.buffer))
  check('reverse 5000', rev.length === 5000 && rev[0] === big[4999] && rev[4999] === big[0])
  check('checkedDiv', hello.checkedDiv(10, 2) === 5)
  const e1 = message(() => hello.checkedDiv(1, 0))
  check('checkedDiv by zero -> message', e1 === 'DivByZero', e1)
  const e2 = message(() => hello.add(2147483647, 1))
  check('add overflow -> message', e2 === 'integer overflow', e2)
  check('recovers after panic', hello.add(1, 2) === 3)
  const e3 = message(() => hello.add(1.5, 1))
  check('non-integer rejected', e3 === '1.5 is not an i32', e3)
  check('fnv1a', hello.fnv1a(new Uint8Array([97]).buffer) === 3826002220)
  out.unshift(failed === 0 ? 'SELFTEST OK' : `SELFTEST FAILED (${failed})`)
  console.log('SELFTEST_RESULT\n' + out.join('\n'))
  return out
}
