import { posix } from 'node:path'
import { isPacked, type TypeDef, type ValueType } from '../interface.ts'
import { usesCodec, type FnModel, type Model, type TypeModel } from '../model.ts'
import { camelCase } from '../names.ts'
import { HEADER } from './header.ts'
import { tsSignature, tsType } from './ts-types.ts'

/**
 * The module that apps import. Blood names cannot contain `$`, so the `$` names in the generated
 * file never clash with a function, a parameter or a type.
 */
export function emitIndexTs(model: Model): string {
  const { moduleName, outputs } = model.config
  const module = (file: string): string => {
    const path = posix.relative(posix.dirname(outputs.index), file).replace(/\.ts$/, '')
    return path.startsWith('.') ? path : `./${path}`
  }
  const enums: Enums = new Set(model.types.filter((t) => t.def.kind === 'enum').map((t) => t.def.name))
  const codec = usesCodec(model) ? `import { ${codecImports(model).join(', ')} } from '${module(outputs.codec)}'\n` : ''
  return `${HEADER}import { NitroModules } from 'react-native-nitro-modules'
${codec}import type { ${moduleName} as $Spec } from '${module(outputs.spec)}'

${model.types.map(({ def }) => `${emitType(def)}\n`).join('')}/** A Blood function failed. */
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
  const [, type, code, escaped = ''] = match
  // Nitro would cut the message at a NUL, so the C++ glue escapes it, and the backslash.
  const message = escaped.replace(/\\\\([\\\\0])/g, (_, c) => (c === '0' ? '\\0' : '\\\\'))
  return type === undefined ? new BloodTrap(Number(code), message) : new BloodError(type, message)
}

${model.functions.some((fn) => fn.params.some((p) => p.type === 'bytes')) ? BUFFER : ''}${model.types.map((type) => emitCodec(type, enums)).join('')}export const ${model.objectName} = {
${model.functions.map((fn) => emitFn(fn, enums)).join('\n')}}
`
}

/** Not `instanceof`: that also accepts an object that only inherits from ArrayBuffer. */
const BUFFER = `// This getter throws for every object that is not really an ArrayBuffer.
const $byteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!

// Release builds of Nitro cast the argument to an ArrayBuffer without a check.
function $buffer(value: ArrayBuffer, name: string): ArrayBuffer {
  try {
    $byteLength.call(value)
  } catch {
    const hint = ArrayBuffer.isView(value) ? ', not a view of one: pass view.buffer, or a copy if the view is only a part of it' : ''
    throw new TypeError(\`\${name}: expected an ArrayBuffer\${hint}\`)
  }
  return value
}

`

/** Names of the enums; every other named type is a struct. */
type Enums = ReadonlySet<string>

/** Only what the file uses: TypeScript can be configured to refuse the rest. */
function codecImports(model: Model): string[] {
  const hasStruct = (way: 'written' | 'read'): boolean => model.types.some((t) => t.def.kind === 'struct' && t[way])
  return [
    ...(model.functions.some((fn) => fn.params.some((p) => isPacked(p.type))) ? ['pack as $pack'] : []),
    ...(model.functions.some((fn) => isPacked(fn.returns)) ? ['unpack as $unpack'] : []),
    ...(hasStruct('read') ? ['type Reader as $Reader'] : []),
    ...(hasStruct('written') ? ['type Writer as $Writer'] : []),
  ]
}

function emitType(def: TypeDef): string {
  if (def.kind === 'enum') return `export type ${def.name} = ${def.variants.map((v) => `'${v}'`).join(' | ')}\n`
  const fields = def.fields.map((f) => `  ${camelCase(f.name)}: ${tsType(f.type)}\n`)
  return `export interface ${def.name} {\n${fields.join('')}}\n`
}

/** What writes and reads one struct or enum, each only if some function needs it. */
function emitCodec({ def, written, read }: TypeModel, enums: Enums): string {
  const { name } = def
  if (def.kind === 'enum') {
    if (!written && !read) return ''
    return `const $variants${name}: readonly ${name}[] = [${def.variants.map((v) => `'${v}'`).join(', ')}]\n\n`
  }
  let code = ''
  if (written) {
    const fields = def.fields.map((f) => {
      const key = camelCase(f.name)
      return `  ${write(f.type, `$value.${key}`, `${name}.${key}`, enums)}\n`
    })
    code += `function $write${name}($w: $Writer, $value: ${name}, $name: string): void {\n  $w.struct($value, $name)\n${fields.join('')}}\n\n`
  }
  if (read) {
    const fields = def.fields.map((f) => `    ${camelCase(f.name)}: ${readValue(f.type, enums)},\n`)
    code += `function $read${name}($r: $Reader): ${name} {\n  return {\n${fields.join('')}  }\n}\n\n`
  }
  return code
}

/** An expression that writes `value` to `$w`. `name` says in errors which value it is. */
function write(type: ValueType, value: string, name: string, enums: Enums): string {
  if (!isPacked(type)) return `$w.${type === 'bytes' ? 'blob' : type}(${value}, '${name}')`
  switch (type.kind) {
    case 'list':
      return `$w.list(${value}, '${name}', ($item) => ${write(type.of, '$item', `${name}[]`, enums)})`
    case 'option':
      return `$w.option(${value}, ($some) => ${write(type.of, '$some', name, enums)})`
    case 'named':
      if (enums.has(type.name)) return `$w.variant(${value}, $variants${type.name}, '${name}')`
      return `$write${type.name}($w, ${value}, '${name}')`
  }
}

/** An expression that reads a value from `$r`. */
function readValue(type: ValueType, enums: Enums): string {
  if (!isPacked(type)) return `$r.${type === 'bytes' ? 'blob' : type}()`
  if (type.kind !== 'named') return `$r.${type.kind}(() => ${readValue(type.of, enums)})`
  return enums.has(type.name) ? `$r.variant($variants${type.name})` : `$read${type.name}($r)`
}

function emitFn(fn: FnModel, enums: Enums): string {
  const args = fn.params.map((p) => {
    if (isPacked(p.type)) return `$pack(($w) => ${write(p.type, p.jsName, p.jsName, enums)})`
    return p.type === 'bytes' ? `$buffer(${p.jsName}, '${p.jsName}')` : p.jsName
  })
  const call = `$native.${fn.jsName}(${args.join(', ')})`
  let result = call
  if (isPacked(fn.returns)) {
    const { returns } = fn
    const isStruct = returns.kind === 'named' && !enums.has(returns.name)
    result = `$unpack(${call}, ${isStruct ? `$read${returns.name}` : `($r) => ${readValue(returns, enums)}`})`
  }
  const doc = fn.fails.length === 0 ? '' : `  /** Throws BloodError: ${fn.fails.join(', ')}. */\n`
  return `${doc}  ${tsSignature(fn, tsType)} {
    try {
      ${fn.returns === 'void' ? '' : 'return '}${result}
    } catch ($error) {
      throw $typed($error)
    }
  },
`
}
