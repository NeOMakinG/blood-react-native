import { Platform } from 'react-native'
import { hello } from 'blood-hello'
import { bench } from 'blood-hello/src/bench'

const RUNS = 9

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

function measure(label: string, iters: number, fn: () => void, unit: 'ns' | 'ms', perIter = true) {
  for (let i = 0; i < Math.min(iters, 1000); i++) fn() // warmup
  const t: number[] = []
  for (let r = 0; r < RUNS; r++) {
    const a = performance.now()
    for (let i = 0; i < iters; i++) fn()
    const dt = performance.now() - a
    t.push(unit === 'ns' ? (dt * 1e6) / iters : perIter ? dt / iters : dt)
  }
  const f = (x: number) => x.toFixed(unit === 'ns' ? 0 : 3)
  return `${label.padEnd(22)} ${f(median(t)).padStart(9)} ${unit} [${f(Math.min(...t))}..${f(Math.max(...t))}]`
}

function fnv1aJs(b: Uint8Array) {
  let h = 2166136261
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619)
  return h >>> 0
}

// `hello` is the generated wrapper, so the Blood numbers include its try/catch; `bench` is the bare Nitro object.
export function runBench(): string[] {
  const out: string[] = [`${Platform.OS} dev=${__DEV__} median of ${RUNS} runs [min..max]`]
  const jsNoop = () => 0
  out.push(measure('noop JS', 200000, () => jsNoop(), 'ns'))
  out.push(measure('noop Nitro C++', 200000, () => bench.noopCpp(), 'ns'))
  out.push(measure('noop Blood', 200000, () => hello.noop(), 'ns'))
  const buf = new ArrayBuffer(1 << 20)
  const view = new Uint8Array(buf)
  for (let i = 0; i < view.length; i++) view[i] = (i * 31) & 255
  const expect = fnv1aJs(view)
  if (hello.fnv1a(buf) !== expect || bench.fnv1aCpp(buf) !== expect) throw new Error('hash mismatch')
  out.push(measure('fnv1a 1MB JS', 5, () => fnv1aJs(view), 'ms'))
  out.push(measure('fnv1a 1MB Nitro C++', 50, () => bench.fnv1aCpp(buf), 'ms'))
  out.push(measure('fnv1a 1MB Blood', 50, () => hello.fnv1a(buf), 'ms'))
  const res = out.join('\n')
  console.log('BENCH_RESULT\n' + res)
  return out
}
