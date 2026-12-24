import { posix } from 'node:path'
import type { FnModel, Model } from '../model.ts'
import { HEADER } from './header.ts'
import { tsSignature } from './ts-signature.ts'

/**
 * The module that apps import. Blood names cannot contain `$`, so the `$` names in the generated
 * file never clash with a function or a parameter.
 */
export function emitIndexTs(model: Model): string {
  const { moduleName, outputs } = model.config
  const spec = posix.relative(posix.dirname(outputs.index), outputs.spec).replace(/\.ts$/, '')
  return `${HEADER}import { NitroModules } from 'react-native-nitro-modules'
import type { ${moduleName} as $Spec } from '${spec.startsWith('.') ? spec : `./${spec}`}'

/** A Blood function failed. */
export class BloodError extends Error {
  /** Name of the Blood error type. */
  readonly type: string

  constructor(type: string, message: string) {
    super(message)
    this.name = 'BloodError'
    this.type = type
  }
}

/** Blood code trapped, for example on an integer overflow. */
export class BloodTrap extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.name = 'BloodTrap'
    this.code = code
  }
}

const $native = NitroModules.createHybridObject<$Spec>('${moduleName}')

// Nitro only throws plain Errors, so the C++ glue puts the kind of error in the message.
// Nitro then adds the name of the method in front: "${moduleName}.method(...): ".
const $PATTERN = /^(?:[\\w.]+\\(\\.\\.\\.\\): )?\\[(?:blood:(\\w+)|blood-trap:(-?\\d+))\\] ?([\\s\\S]*)$/

function $typed(error: unknown): unknown {
  const match = error instanceof Error ? $PATTERN.exec(error.message) : null
  if (match === null) return error
  const [, type, code, message = ''] = match
  return type === undefined ? new BloodTrap(Number(code), message) : new BloodError(type, message)
}

export const ${model.objectName} = {
${model.functions.map(emitFn).join('\n')}}
`
}

function emitFn(fn: FnModel): string {
  const call = `$native.${fn.jsName}(${fn.params.map((p) => p.jsName).join(', ')})`
  const doc = fn.fails.length === 0 ? '' : `  /** Throws BloodError: ${fn.fails.join(', ')}. */\n`
  return `${doc}  ${tsSignature(fn)} {
    try {
      ${fn.returns === 'void' ? '' : 'return '}${call}
    } catch ($error) {
      throw $typed($error)
    }
  },
`
}
