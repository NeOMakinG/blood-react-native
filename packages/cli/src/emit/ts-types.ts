import { isPacked, TS_TYPES, type ReturnType } from '../interface.ts'
import type { FnModel } from '../model.ts'

/** A type as apps see it: `(string | undefined)[]`. */
export function tsType(type: ReturnType): string {
  if (type === 'void') return 'void'
  if (!isPacked(type)) return TS_TYPES[type]
  if (type.kind === 'named') return type.name
  const of = tsType(type.of)
  if (type.kind === 'option') return `${of} | undefined`
  return isPacked(type.of) && type.of.kind === 'option' ? `(${of})[]` : `${of}[]`
}

/** The same type in the Nitro spec: packed values cross as their bytes. */
export function nitroType(type: ReturnType): string {
  if (type === 'void') return 'void'
  if (isPacked(type)) return 'ArrayBuffer'
  // Aliases of bigint: nitrogen has to know the sign.
  if (type === 'i64') return 'Int64'
  if (type === 'u64') return 'UInt64'
  return TS_TYPES[type]
}

/** `add(a: number, b: number): number` */
export function tsSignature(fn: FnModel, typeName: (type: ReturnType) => string): string {
  const params = fn.params.map((p) => `${p.jsName}: ${typeName(p.type)}`)
  return `${fn.jsName}(${params.join(', ')}): ${typeName(fn.returns)}`
}
