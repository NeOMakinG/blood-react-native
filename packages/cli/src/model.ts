import type { Config } from './config.ts'
import { isBuffered, type Interface, type ReturnType, type ValueType } from './interface.ts'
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

/** Everything the emitters need: the interface joined with the configuration. */
export interface Model {
  config: Config
  /** Name of the exported JS object: `hello` for module `Hello`. */
  objectName: string
  functions: FnModel[]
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
  return { config, objectName: lowerFirst(config.moduleName), functions }
}
