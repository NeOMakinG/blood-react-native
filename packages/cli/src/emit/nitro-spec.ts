import type { Model } from '../model.ts'
import { HEADER } from './header.ts'
import { nitroType, tsSignature } from './ts-types.ts'

/** The Nitro HybridObject spec, from which nitrogen writes the JSI bindings. */
export function emitNitroSpec(model: Model): string {
  const used = new Set(model.functions.flatMap((fn) => [fn.returns, ...fn.params.map((p) => p.type)]).map(nitroType))
  const imports = ['HybridObject', ...['Int64', 'UInt64'].filter((name) => used.has(name))]
  return `${HEADER}import type { ${imports.join(', ')} } from 'react-native-nitro-modules'

export interface ${model.config.moduleName} extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
${model.functions.map((fn) => `  ${tsSignature(fn, nitroType)}\n`).join('')}}
`
}
