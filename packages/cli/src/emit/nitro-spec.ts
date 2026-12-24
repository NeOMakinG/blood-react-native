import type { Model } from '../model.ts'
import { HEADER } from './header.ts'
import { tsSignature } from './ts-signature.ts'

/** The Nitro HybridObject spec, from which nitrogen writes the JSI bindings. */
export function emitNitroSpec(model: Model): string {
  return `${HEADER}import type { HybridObject } from 'react-native-nitro-modules'

export interface ${model.config.moduleName} extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
${model.functions.map((fn) => `  ${tsSignature(fn)}\n`).join('')}}
`
}
