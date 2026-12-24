import { camelCase, isHybridObjectMember, isKeyword } from './names.ts'
import { Problems, show } from './problems.ts'

/** Types that cross the bridge (docs/interface-schema.md), and their TypeScript type. */
export const TS_TYPES = {
  i8: 'number',
  i16: 'number',
  i32: 'number',
  u8: 'number',
  u16: 'number',
  u32: 'number',
  f32: 'number',
  f64: 'number',
  bool: 'boolean',
  str: 'string',
  bytes: 'ArrayBuffer',
} as const

export type ValueType = keyof typeof TS_TYPES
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

/** What `rn_interface()` returns, validated. */
export interface Interface {
  module: string
  service: string
  functions: Fn[]
}

/**
 * Direct functions return their C scalar. Buffered ones take a trailing `(out, cap)`, and return
 * the size of the result or UINT64_MAX.
 */
export function isBuffered(fn: Fn): boolean {
  return fn.returns === 'str' || fn.returns === 'bytes' || fn.fails.length > 0
}

const FN_NAME = /^_?[a-z][A-Za-z0-9_]*$/
const TYPE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Validates interface JSON version 1; `source` names it in errors. */
export function parseInterface(json: unknown, source = 'interface.json'): Interface {
  const problems = new Problems(source)
  const raw = problems.object('', json, ['version', 'module', 'service', 'functions']) ?? {}
  if (raw['version'] !== 1) {
    problems.add('version', `expected 1, got ${show(raw['version'])}`)
    // Another version may differ everywhere, so the other problems would only be noise.
    problems.throwIfAny()
  }
  const module = problems.string('module', raw['module'], TYPE_NAME, 'a name') ?? ''
  const service = problems.string('service', raw['service'], TYPE_NAME, 'a name') ?? ''
  const functions = list(problems, 'functions', raw['functions']).map((fn, i) => parseFn(problems, i, fn))
  if (Array.isArray(raw['functions']) && functions.length === 0) problems.add('functions', 'the service has no operations')
  refuseCollisions(problems, 'functions', functions)
  problems.throwIfAny()
  return { module, service, functions }
}

function parseFn(problems: Problems, index: number, json: unknown): Fn {
  const at = `functions[${index}]`
  const raw = problems.object(at, json, ['name', 'params', 'returns', 'fails', 'async']) ?? {}
  const name = parseName(problems, `${at}.name`, raw['name'])
  const where = name === '' ? at : `function ${name}`
  if (isHybridObjectMember(camelCase(name))) {
    problems.add(where, `"${camelCase(name)}" is a member of every Nitro object; rename the function`)
  }

  const params = list(problems, `${where}: params`, raw['params']).map((param, i): Param => {
    const paramAt = `${where}: params[${i}]`
    const p = problems.object(paramAt, param, ['name', 'type']) ?? {}
    const paramName = parseName(problems, `${paramAt}.name`, p['name'])
    const type = parseType(problems, paramName === '' ? paramAt : `${where}: parameter ${paramName}`, p['type'])
    return { name: paramName, type: type === 'void' ? 'i32' : type }
  })
  refuseCollisions(problems, `${where}: params`, params)

  const returns = parseType(problems, `${where}: returns`, raw['returns'], true)
  const fails = list(problems, `${where}: fails`, raw['fails']).map(
    (error, i) => problems.string(`${where}: fails[${i}]`, error, TYPE_NAME, 'an error type name') ?? '',
  )
  if (new Set(fails).size !== fails.length) problems.add(where, 'fails lists the same error twice')
  if (raw['async'] !== false) {
    problems.add(where, `async must be false (async is not supported yet), got ${show(raw['async'])}`)
  }
  return { name, params, returns, fails }
}

function parseName(problems: Problems, where: string, value: unknown): string {
  const name = problems.string(where, value, FN_NAME, 'a snake_case name') ?? ''
  if (name.startsWith('rn_')) problems.add(where, `"${name}": names starting with rn_ are reserved for the bridge`)
  if (isKeyword(camelCase(name))) {
    problems.add(where, `"${camelCase(name)}" is a keyword or macro in C++ or JavaScript; rename it in Blood`)
  }
  return name
}

function parseType(problems: Problems, where: string, value: unknown, allowVoid = false): ReturnType {
  if (typeof value === 'string' && Object.hasOwn(TS_TYPES, value)) return value as ValueType
  if (value === 'void' && allowVoid) return 'void'
  const supported = [...Object.keys(TS_TYPES), ...(allowVoid ? ['void'] : [])].join(' ')
  problems.add(where, `unsupported type ${show(value)} (supported: ${supported})`)
  return 'void'
}

function list(problems: Problems, where: string, value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  problems.add(where, `expected an array, got ${show(value)}`)
  return []
}

/** Two Blood names can become one JS name: `get_1` and `get1`. */
function refuseCollisions(problems: Problems, where: string, items: { name: string }[]): void {
  const seen = new Map<string, string>()
  for (const { name } of items) {
    if (name === '') continue
    const jsName = camelCase(name)
    const other = seen.get(jsName)
    if (other !== undefined) {
      problems.add(where, `"${other}" and "${name}" both become "${jsName}" in JavaScript; rename one`)
    }
    seen.set(jsName, name)
  }
}
