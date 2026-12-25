import { camelCase, isHybridObjectMember, isKeyword, isTakenTypeName } from './names.ts'
import { Problems, show } from './problems.ts'

/** Types with a name in the interface JSON (docs/interface-schema.md), and their TypeScript type. */
export const TS_TYPES = {
  i8: 'number',
  i16: 'number',
  i32: 'number',
  i64: 'bigint',
  u8: 'number',
  u16: 'number',
  u32: 'number',
  u64: 'bigint',
  f32: 'number',
  f64: 'number',
  bool: 'boolean',
  str: 'string',
  bytes: 'ArrayBuffer',
} as const

export type PlainType = keyof typeof TS_TYPES

/** Cross as the bytes of Blood's `bind.Pack`, which the generated TypeScript writes and reads. */
export type PackedType = { kind: 'list' | 'option'; of: ValueType } | { kind: 'named'; name: string }

export type ValueType = PlainType | PackedType
export type ReturnType = ValueType | 'void'

export interface Param {
  name: string
  type: ValueType
}

export interface Fn {
  name: string
  params: Param[]
  returns: ReturnType
  /** Names of the Blood error types; not empty means that the call can throw a BloodError. */
  fails: string[]
}

/** A struct or enum of the interface. Fields and variants are in wire order. */
export type TypeDef =
  | { name: string; kind: 'struct'; fields: Param[] }
  | { name: string; kind: 'enum'; variants: string[] }

/** What `rn_interface()` returns, validated. */
export interface Interface {
  module: string
  service: string
  /** Each one after those that its fields use. */
  types: TypeDef[]
  functions: Fn[]
}

export function isPacked(type: ReturnType): type is PackedType {
  return typeof type === 'object'
}

/**
 * Direct functions return their C scalar. Buffered ones take a trailing `(out, cap)`, and return
 * the size of the result or UINT64_MAX.
 */
export function isBuffered(fn: Fn): boolean {
  return (
    fn.returns === 'str' || fn.returns === 'bytes' || isPacked(fn.returns) ||
    fn.fails.length > 0 || fn.params.some((p) => isPacked(p.type))
  )
}

const FN_NAME = /^_?[a-z][A-Za-z0-9_]*$/
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Validates interface JSON; `source` names it in errors. */
export function parseInterface(json: unknown, source = 'interface.json'): Interface {
  const problems = new Problems(source)
  const version = typeof json === 'object' && json !== null && 'version' in json ? json.version : undefined
  const keys = ['version', 'module', 'service', ...(version === 1 ? [] : ['types']), 'functions']
  const raw = problems.object('', json, keys) ?? {}
  if (version !== 1 && version !== 2) {
    problems.add('version', `expected 1 or 2, got ${show(version)}`)
    // Another version may differ everywhere, so the other problems would only be noise.
    problems.throwIfAny()
  }
  return new Parser(problems, version === 1).parse(raw)
}

class Parser {
  readonly #problems: Problems
  /** Version 1 has no 64-bit integers and no packed types. */
  readonly #isVersion1: boolean
  /** Those read so far. A type can only use earlier ones, so there are no cycles. */
  readonly #types = new Map<string, TypeDef>()

  constructor(problems: Problems, isVersion1: boolean) {
    this.#problems = problems
    this.#isVersion1 = isVersion1
  }

  parse(raw: Record<string, unknown>): Interface {
    const problems = this.#problems
    const module = problems.string('module', raw['module'], NAME, 'a name') ?? ''
    const service = problems.string('service', raw['service'], NAME, 'a name') ?? ''
    if (!this.#isVersion1) this.#list('types', raw['types']).forEach((type, i) => this.#typeDef(`types[${i}]`, type))
    const functions = this.#list('functions', raw['functions']).map((fn, i) => this.#fn(`functions[${i}]`, fn))
    if (Array.isArray(raw['functions']) && functions.length === 0) problems.add('functions', 'the service has no operations')
    this.#refuseCollisions('functions', functions)
    problems.throwIfAny()
    return { module, service, types: [...this.#types.values()], functions }
  }

  #typeDef(at: string, json: unknown): void {
    const problems = this.#problems
    const isEnum = typeof json === 'object' && json !== null && 'kind' in json && json.kind === 'enum'
    const raw = problems.object(at, json, ['name', 'kind', isEnum ? 'variants' : 'fields'])
    if (raw === undefined) return
    const name = problems.string(`${at}.name`, raw['name'], NAME, 'a type name') ?? ''
    const where = name === '' ? at : `type ${name}`
    if (isTakenTypeName(name)) {
      problems.add(where, `"${name}" already means something else in the generated TypeScript; rename it in Blood`)
    }
    if (this.#types.has(name)) problems.add(where, 'declared twice')

    let def: TypeDef
    if (isEnum) {
      const variants = this.#list(`${where}: variants`, raw['variants']).map(
        (variant, i) => problems.string(`${where}: variants[${i}]`, variant, NAME, 'a variant name') ?? '',
      )
      if (Array.isArray(raw['variants']) && variants.length === 0) problems.add(where, 'an enum needs variants')
      if (new Set(variants).size !== variants.length) problems.add(where, 'variants lists the same name twice')
      def = { name, kind: 'enum', variants }
    } else if (raw['kind'] === 'struct') {
      const fields = this.#list(`${where}: fields`, raw['fields']).map((field, i): Param => {
        const fieldAt = `${where}: fields[${i}]`
        const f = problems.object(fieldAt, field, ['name', 'type']) ?? {}
        // Any name works as the key of a JS object, also a keyword.
        const fieldName = problems.string(`${fieldAt}.name`, f['name'], NAME, 'a field name') ?? ''
        return { name: fieldName, type: this.#value(fieldName === '' ? fieldAt : `${where}: field ${fieldName}`, f['type']) }
      })
      if (Array.isArray(raw['fields']) && fields.length === 0) problems.add(where, 'a struct needs fields')
      this.#refuseCollisions(`${where}: fields`, fields)
      def = { name, kind: 'struct', fields }
    } else {
      problems.add(where, `unsupported kind ${show(raw['kind'])} (supported: struct enum)`)
      def = { name, kind: 'enum', variants: [] }
    }
    // Also after a problem: otherwise every use of the type would be reported too.
    if (name !== '') this.#types.set(name, def)
  }

  #fn(at: string, json: unknown): Fn {
    const problems = this.#problems
    const raw = problems.object(at, json, ['name', 'params', 'returns', 'fails', 'async']) ?? {}
    const name = this.#name(`${at}.name`, raw['name'])
    const where = name === '' ? at : `function ${name}`
    if (isHybridObjectMember(camelCase(name))) {
      problems.add(where, `"${camelCase(name)}" is a member of every Nitro object; rename the function`)
    }

    const params = this.#list(`${where}: params`, raw['params']).map((param, i): Param => {
      const paramAt = `${where}: params[${i}]`
      const p = problems.object(paramAt, param, ['name', 'type']) ?? {}
      const paramName = this.#name(`${paramAt}.name`, p['name'])
      return { name: paramName, type: this.#value(paramName === '' ? paramAt : `${where}: parameter ${paramName}`, p['type']) }
    })
    this.#refuseCollisions(`${where}: params`, params)

    const returns = raw['returns'] === 'void' ? 'void' : this.#value(`${where}: returns`, raw['returns'], ['void'])
    const fails = this.#list(`${where}: fails`, raw['fails']).map(
      (error, i) => problems.string(`${where}: fails[${i}]`, error, NAME, 'an error type name') ?? '',
    )
    if (new Set(fails).size !== fails.length) problems.add(where, 'fails lists the same error twice')
    if (raw['async'] !== false) {
      problems.add(where, `async must be false (async is not supported yet), got ${show(raw['async'])}`)
    }
    return { name, params, returns, fails }
  }

  #name(where: string, value: unknown): string {
    const problems = this.#problems
    const name = problems.string(where, value, FN_NAME, 'a snake_case name') ?? ''
    if (name.startsWith('rn_')) problems.add(where, `"${name}": names starting with rn_ are reserved for the bridge`)
    if (isKeyword(camelCase(name))) {
      problems.add(where, `"${camelCase(name)}" is a keyword or macro in C++ or JavaScript; rename it in Blood`)
    }
    return name
  }

  /** A type expression. `also` lists what the caller accepts besides, for the message. */
  #value(where: string, json: unknown, also: string[] = []): ValueType {
    const problems = this.#problems
    const failed: ValueType = 'i32'
    if (typeof json === 'object' && json !== null && !this.#isVersion1) {
      const kind = 'kind' in json ? json.kind : undefined
      switch (kind) {
        case 'list':
        case 'option': {
          const raw = problems.object(where, json, ['kind', 'of']) ?? {}
          const of = this.#value(`${where}: ${kind} item`, raw['of'])
          if (kind === 'list' && of === 'u8') problems.add(where, 'a list of u8 must be "bytes"')
          if (kind === 'option' && isPacked(of) && of.kind === 'option') {
            problems.add(where, 'an option directly in an option is not supported: JavaScript has one undefined')
          }
          return { kind, of }
        }
        case 'named': {
          const raw = problems.object(where, json, ['kind', 'name']) ?? {}
          const name = problems.string(`${where}: name`, raw['name'], NAME, 'a type name')
          if (name === undefined) return failed
          if (!this.#types.has(name)) problems.add(where, `type "${name}" is not in types, or comes after this use`)
          return { kind, name }
        }
        default:
          problems.add(where, `unsupported kind ${show(kind)} (supported: list option named)`)
          return failed
      }
    }
    const plain = Object.keys(TS_TYPES).filter((type) => !this.#isVersion1 || (type !== 'i64' && type !== 'u64'))
    if (typeof json === 'string' && plain.includes(json)) return json as PlainType
    const objects = this.#isVersion1 ? '' : ', and objects of kind list, option or named'
    problems.add(where, `unsupported type ${show(json)} (supported: ${[...plain, ...also].join(' ')}${objects})`)
    return failed
  }

  #list(where: string, value: unknown): unknown[] {
    if (Array.isArray(value)) return value
    this.#problems.add(where, `expected an array, got ${show(value)}`)
    return []
  }

  /** Two Blood names can become one JS name: `get_1` and `get1`. */
  #refuseCollisions(where: string, items: { name: string }[]): void {
    const seen = new Map<string, string>()
    for (const { name } of items) {
      if (name === '') continue
      const jsName = camelCase(name)
      const other = seen.get(jsName)
      if (other !== undefined) {
        this.#problems.add(where, `"${other}" and "${name}" both become "${jsName}" in JavaScript; rename one`)
      }
      seen.set(jsName, name)
    }
  }
}
