import type { FnModel, Model } from '../model.ts'
import { isPacked, type ValueType } from '../interface.ts'
import { HEADER } from './header.ts'

/**
 * The Blood file with one `@export` per operation. A deriver cannot write `@export`, so each one
 * calls the `rn_<op>` function that `@derive(rn.Module)` wrote.
 */
export function emitExports(model: Model): string {
  const { service, prefix } = model.config
  // The file sits next to the package's main.blood, so it is `<package>.exports`.
  const namespace = `${service.slice(0, service.indexOf('.'))}.exports`
  const blocks = [
    `namespace ${namespace}`,
    ...model.functions.map((fn) => emitFn(model, fn)),
    runtimeFn(prefix, 'rn_read', 'read_result'),
    runtimeFn(prefix, 'rn_error', 'read_error'),
  ]
  return `${HEADER}${blocks.join('\n\n')}\n`
}

function emitFn(model: Model, fn: FnModel): string {
  const { service, layer } = model.config
  const params = fn.params.map((p) => `${p.bloodName}: ${bloodType(p.type)}`)
  const args = fn.params.map((p) => p.bloodName)
  const provided = [layer]
  let returns = fn.returns === 'void' ? '' : ` -> ${bloodType(fn.returns)}`
  if (fn.buffered) {
    params.push('mut rn_out: [u8]')
    args.push('mut rn_out')
    provided.push('rn.Runtime')
    returns = ' -> u64'
  }
  const call = `${service}.rn_${fn.bloodName}(${args.join(', ')})`
  return (
    `@export("${fn.symbol}")\n` +
    `pub fn ${fn.bloodName}(${params.join(', ')})${returns} { provide { ${provided.join(', ')} } { ${call} } }`
  )
}

function runtimeFn(prefix: string, name: string, stashOp: string): string {
  return (
    `@export("${prefix}_${name}")\n` +
    `pub fn ${name}(mut rn_out: [u8]) -> u64 { provide { rn.Runtime } { rn.Stash.${stashOp}(mut rn_out) } }`
  )
}

function bloodType(type: ValueType): string {
  return type === 'str' || type === 'bytes' || isPacked(type) ? '[u8]' : type
}
