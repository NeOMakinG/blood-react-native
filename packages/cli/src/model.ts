import type { Config } from './config.ts'
import { isBuffered, isPacked, type Interface, type ReturnType, type TypeDef, type ValueType } from './interface.ts'
import { camelCase, lowerFirst } from './names.ts'
import { Problems } from './problems.ts'

export interface FnModel {
  bloodName: string
  jsName: string
  /** C symbol: `<prefix>_<bloodName>`. */
  symbol: string
  /** See `isBuffered`: decides the C signature. */
  buffered: boolean
  params: { bloodName: string; jsName: string; type: ValueType }[]
  returns: ReturnType
  fails: string[]
}

/** A struct or enum of the interface, and which way it crosses, also as part of another type. */
export interface TypeModel {
  def: TypeDef
  /** Part of a parameter: TypeScript has to write it. */
  written: boolean
  /** Part of a result: TypeScript has to read it. */
  read: boolean
}

/** Everything the emitters need: the interface joined with the configuration. */
export interface Model {
  config: Config
  /** Name of the exported JS object: `hello` for module `Hello`. */
  objectName: string
  types: TypeModel[]
  functions: FnModel[]
}

/** Whether TypeScript packs or unpacks anything, which needs `codec.ts`. */
export function usesCodec(model: Model): boolean {
  return model.functions.some((fn) => isPacked(fn.returns) || fn.params.some((p) => isPacked(p.type)))
}

export function buildModel(config: Config, iface: Interface): Model {
  const problems = new Problems('the interface, used with this configuration,')
  const service = config.service.slice(config.service.lastIndexOf('.') + 1)
  if (service !== iface.service) {
    problems.add('service', `the configuration names "${config.service}", but the interface describes "${iface.service}"`)
  }
  // The exports name these packages, and a Blood parameter shadows a package.
  const packages = [config.service, config.layer, 'rn'].map((path) => path.split('.', 1)[0])
  const functions = iface.functions.map((fn): FnModel => {
    const symbol = `${config.prefix}_${fn.name}`
    if (symbol.startsWith(`${config.rtPrefix}_`)) {
      problems.add(`function ${fn.name}`, `its symbol ${symbol} clashes with rtPrefix "${config.rtPrefix}"`)
    }
    for (const { name } of fn.params) {
      if (packages.includes(name)) {
        problems.add(`function ${fn.name}`, `parameter "${name}" hides the Blood package "${name}" in the exports; rename it`)
      }
    }
    return {
      bloodName: fn.name,
      jsName: camelCase(fn.name),
      symbol,
      buffered: isBuffered(fn),
      params: fn.params.map((p) => ({ bloodName: p.name, jsName: camelCase(p.name), type: p.type })),
      returns: fn.returns,
      fails: fn.fails,
    }
  })
  problems.throwIfAny()
  const written = namedIn(iface, iface.functions.flatMap((fn) => fn.params.map((p) => p.type)))
  const read = namedIn(iface, iface.functions.map((fn) => fn.returns))
  const types = iface.types.map((def) => ({ def, written: written.has(def.name), read: read.has(def.name) }))
  return { config, objectName: lowerFirst(config.moduleName), types, functions }
}

/** The names of the structs and enums in `roots`, also inside other types. */
function namedIn(iface: Interface, roots: ReturnType[]): Set<string> {
  const names = new Set<string>()
  const visit = (type: ReturnType): void => {
    if (!isPacked(type)) return
    if (type.kind !== 'named') return visit(type.of)
    if (names.has(type.name)) return
    names.add(type.name)
    const def = iface.types.find((t) => t.name === type.name)
    if (def?.kind === 'struct') def.fields.forEach((f) => visit(f.type))
  }
  roots.forEach(visit)
  return names
}
