import { Platform } from 'react-native'
import { CrabyHello as hello } from 'craby-hello'

// Same harness, cases and iteration counts as examples/app/bench.ts.
const RUNS = 9
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
let sink = 0 // consumed so no call is dead code

function measure(label: string, iters: number, fn: () => unknown): string {
  for (let i = 0; i < Math.min(iters, 500); i++) fn() // warmup
  const t: number[] = []
  for (let r = 0; r < RUNS; r++) {
    const a = performance.now()
    for (let i = 0; i < iters; i++) {
      const v = fn()
      if (typeof v === 'number') sink += v
    }
    t.push(((performance.now() - a) * 1e6) / iters) // ns per call
  }
  const f = (ns: number) => (ns >= 1e5 ? `${(ns / 1e6).toFixed(3)} ms` : `${ns.toFixed(0)} ns`)
  return `${label.padEnd(26)} ${f(median(t)).padStart(10)} [${f(Math.min(...t))}..${f(Math.max(...t))}]`
}

function fnv1aJs(b: Uint8Array) {
  let h = 2166136261
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619)
  return h >>> 0
}
function reverseJs(b: ArrayBuffer): ArrayBuffer {
  const s = new Uint8Array(b)
  const o = new Uint8Array(s.length)
  for (let i = 0, n = s.length; i < n; i++) o[i] = s[n - 1 - i]
  return o.buffer
}
const greetJs = (n: string) => `Hello, ${n}!`
const checkedDivJs = (a: number, b: number) => {
  if (b === 0) throw new Error('DivByZero')
  return (a / b) | 0
}
const addJs = (a: number, b: number) => {
  const r = a + b
  if (r > 2147483647 || r < -2147483648) throw new Error('overflow')
  return r
}

function fill(n: number): ArrayBuffer {
  const b = new Uint8Array(n)
  for (let i = 0; i < n; i++) b[i] = (i * 31) & 255
  return b.buffer
}

function fails(fn: () => unknown) {
  return () => {
    try {
      fn()
    } catch {
      sink++
    }
  }
}

export function hashLoop(): string[] {
  const big = fill(1 << 20)
  const start = performance.now()
  let calls = 0
  for (; performance.now() - start < 20000; calls++) sink += hello.fnv1a(big)
  return [`fnv1a 1 MiB: ${calls} calls, mean ${((performance.now() - start) / calls).toFixed(3)} ms`]
}

export function runBench(): string[] {
  const out: string[] = [`${Platform.OS} dev=${__DEV__} median of ${RUNS} runs [min..max], per call`]
  const small = fill(64)
  const big = fill(1 << 20)
  if (hello.fnv1a(big) !== fnv1aJs(new Uint8Array(big))) throw new Error('hash mismatch')
  if (hello.greet('World') !== greetJs('World')) throw new Error('greet mismatch')
  const cases: [string, number, () => unknown, () => unknown][] = [
    ['noop', 200000, () => 0, () => hello.noop()],
    ['add', 200000, () => addJs(40, 2), () => hello.add(40, 2)],
    ['greet("World")', 100000, () => greetJs('World'), () => hello.greet('World')],
    ['reverse 64 B', 50000, () => reverseJs(small), () => hello.reverse(small)],
    ['reverse 1 MiB', 20, () => reverseJs(big), () => hello.reverse(big)],
    ['fnv1a 1 MiB', 20, () => fnv1aJs(new Uint8Array(big)), () => hello.fnv1a(big)],
    ['checkedDiv(1,0) throws', 20000, fails(() => checkedDivJs(1, 0)), fails(() => hello.checkedDiv(1, 0))],
  ]
  for (const [name, iters, js, craby] of cases) {
    out.push(`-- ${name}`)
    out.push(measure('  JS', iters, js))
    out.push(measure('  Rust (craby)', iters, craby))
  }
  console.log('BENCH_RESULT\n' + out.join('\n') + `\n(sink ${sink})`)
  return out
}
