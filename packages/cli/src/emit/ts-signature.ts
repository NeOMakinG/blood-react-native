import type { FnModel } from '../model.ts'
import { TS_TYPES } from '../interface.ts'

/** `add(a: number, b: number): number`, shared by the Nitro spec and its wrapper. */
export function tsSignature(fn: FnModel): string {
  const params = fn.params.map((p) => `${p.jsName}: ${TS_TYPES[p.type]}`)
  return `${fn.jsName}(${params.join(', ')}): ${fn.returns === 'void' ? 'void' : TS_TYPES[fn.returns]}`
}
