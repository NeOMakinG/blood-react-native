import { realpathSync } from 'node:fs'
import { basename, posix, resolve } from 'node:path'
import { isKeyword, lowerFirst } from './names.ts'
import { Problems, show, type JsonObject } from './problems.ts'

/** Where each generated file goes, relative to the directory of `blood-rn.json`. */
export interface Outputs {
  /** The `@export` functions, compiled with the Blood package. */
  exports: string
  /** The Nitro spec. Nitrogen only finds files named `*.nitro.ts`. */
  spec: string
  /** The typed wrapper that apps import. */
  index: string
  nitroJson: string
  /** The C++ class that implements the spec. Nitrogen includes it as `Hybrid<moduleName>.hpp`. */
  cppHeader: string
  cppSource: string
  /** The call protocol the class uses; needs no Nitro, so it can be tested on its own. */
  cppBridge: string
}

/** `blood-rn.json`, with the defaults filled in. */
export interface Config {
  moduleName: string
  bloodDir: string
  service: string
  layer: string
  prefix: string
  rtPrefix: string
  /** The C header that `blood build --emit-header` writes. */
  headerName: string
  cxxNamespace: string
  androidNamespace: string
  iosModuleName: string
  outputs: Outputs
}

/** Where one run reads and writes. An output must not overwrite an input. */
export interface Locations {
  /** `blood-rn.json`; also names it in errors. */
  config: string
  interface: string
  /** The directory that the outputs are relative to. */
  outDir: string
}

const KEYS: readonly (keyof Config)[] = [
  'moduleName', 'bloodDir', 'service', 'layer', 'prefix', 'rtPrefix', 'headerName',
  'cxxNamespace', 'androidNamespace', 'iosModuleName', 'outputs',
]
const OUTPUT_KEYS: readonly (keyof Outputs)[] = [
  'exports', 'spec', 'index', 'nitroJson', 'cppHeader', 'cppSource', 'cppBridge',
]

const PASCAL = /^[A-Z][A-Za-z0-9]*$/
const C_NAME = /^[A-Za-z][A-Za-z0-9_]*$/
/** What `blood build --rt-prefix` accepts. */
const RT_PREFIX = /^[A-Za-z](?:\w{0,30}[A-Za-z0-9])?$/
const HEADER_NAME = /^\w[\w.-]*\.h$/
const DOTTED = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/
/** Paths go unescaped into generated code and build files. */
const PATH = /^[A-Za-z0-9_./@+-]+$/
const BLOOD_PATH = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)+$/

/** These would shadow, or be shadowed by, a type the generated code uses. */
const TAKEN_MODULE_NAMES = ['ArrayBuffer', 'HybridObject', 'Object']
/** Nitrogen refuses these in names and namespaces. */
const NITRO_RESERVED = ['core', 'nitro', 'NitroModules']

const DEFAULT_LOCATIONS: Locations = { config: 'blood-rn.json', interface: 'interface.json', outDir: '.' }

/** Validates the content of `blood-rn.json`. */
export function parseConfig(json: unknown, locations = DEFAULT_LOCATIONS): Config {
  const problems = new Problems(locations.config)
  const raw = problems.object('', json, KEYS) ?? {}
  // A failed field becomes '': the problem is recorded, and nothing is returned at the end.
  const text = (key: keyof Config, pattern: RegExp, expected: string, fallback?: string): string =>
    problems.string(key, raw[key] ?? fallback, pattern, expected) ?? ''

  const moduleName = text('moduleName', PASCAL, 'a PascalCase name like "Hello"')
  if (TAKEN_MODULE_NAMES.includes(moduleName) || isKeyword(lowerFirst(moduleName))) {
    problems.add('moduleName', `"${moduleName}" is reserved, pick another name`)
  }

  const bloodDir = path(problems, 'bloodDir', raw['bloodDir'])
  const service = text('service', BLOOD_PATH, 'a full Blood path like "blood_hello.Hello"')
  const layer = text('layer', BLOOD_PATH, 'a full Blood path like "blood_hello.Hello.Live"')

  const prefix = text('prefix', C_NAME, 'a C name like "bhello"')
  if (/^blood(_|$)/.test(prefix)) {
    problems.add('prefix', `"${prefix}" clashes with the Blood runtime's own blood_* symbols`)
  }
  const rtPrefix = text(
    'rtPrefix', RT_PREFIX, 'at most 32 letters, digits or "_", like "bhello_rt"', `${prefix || 'x'}_rt`,
  )
  if (rtPrefix !== '' && rtPrefix === prefix) problems.add('rtPrefix', 'must differ from prefix')

  const headerName = text('headerName', HEADER_NAME, 'a file name like "bhello.h"', `${prefix || 'x'}.h`)

  const cxxNamespace = text('cxxNamespace', DOTTED, 'a name like "blood" or "acme.hello"', 'blood')
  const androidNamespace = text('androidNamespace', DOTTED, 'a name like "bloodhello" or "acme.hello"')
  const iosModuleName = text('iosModuleName', C_NAME, 'the pod name, like "BloodHello"')
  for (const [key, value] of Object.entries({ cxxNamespace, androidNamespace, iosModuleName })) {
    for (const part of value.split('.')) {
      if (NITRO_RESERVED.includes(part) || isKeyword(part)) problems.add(key, `"${part}" is reserved`)
    }
  }

  const outputs = parseOutputs(problems, raw['outputs'] ?? {}, bloodDir, moduleName)
  for (const [key, file] of Object.entries(outputs)) {
    const target = resolve(locations.outDir, file)
    for (const input of [locations.config, locations.interface]) {
      if (sameFile(target, resolve(input))) problems.add(`outputs.${key}`, `would overwrite the input file ${input}`)
    }
  }
  problems.throwIfAny()
  return {
    moduleName, bloodDir, service, layer, prefix, rtPrefix, headerName, cxxNamespace, androidNamespace,
    iosModuleName, outputs,
  }
}

function parseOutputs(problems: Problems, value: unknown, bloodDir: string, moduleName: string): Outputs {
  const raw: JsonObject = problems.object('outputs', value, OUTPUT_KEYS) ?? {}
  const output = (key: keyof Outputs, fallback: string): string =>
    path(problems, `outputs.${key}`, raw[key] ?? fallback)
  const outputs: Outputs = {
    exports: output('exports', posix.join(bloodDir, 'exports.blood')),
    spec: output('spec', `src/specs/${moduleName}.nitro.ts`),
    index: output('index', 'src/index.ts'),
    nitroJson: output('nitroJson', 'nitro.json'),
    cppHeader: output('cppHeader', `cpp/Hybrid${moduleName}.hpp`),
    cppSource: output('cppSource', `cpp/Hybrid${moduleName}.cpp`),
    cppBridge: output('cppBridge', 'cpp/BloodBridge.hpp'),
  }
  if (!outputs.spec.endsWith('.nitro.ts')) problems.add('outputs.spec', 'must end with .nitro.ts')
  const header = `Hybrid${moduleName}.hpp`
  if (posix.basename(outputs.cppHeader) !== header) {
    problems.add('outputs.cppHeader', `must be named ${header}, which nitrogen includes`)
  }
  const seen = new Map<string, string>()
  for (const [key, file] of Object.entries(outputs)) {
    const other = seen.get(file)
    if (other !== undefined) problems.add(`outputs.${key}`, `same file as outputs.${other}: ${file}`)
    seen.set(file, key)
  }
  return outputs
}

/** A normalized relative path that stays inside the project. */
function path(problems: Problems, where: string, value: unknown): string {
  if (typeof value !== 'string' || !PATH.test(value)) {
    problems.add(where, `expected a relative path of letters, digits and _ . / @ + -, got ${show(value)}`)
    return ''
  }
  const normal = posix.normalize(value)
  if (posix.isAbsolute(normal) || normal === '..' || normal.startsWith('../')) {
    problems.add(where, `must stay inside the directory of the config file, got ${show(value)}`)
  }
  return normal
}

/** Same file, also through symlinks and on case-insensitive disks (compares real paths when they exist). */
export function sameFile(a: string, b: string): boolean {
  if (a === b) return true
  const real = (p: string): string | undefined => {
    try {
      return realpathSync.native(p)
    } catch {
      return undefined
    }
  }
  const ra = real(a)
  const rb = real(b)
  if (ra !== undefined && rb !== undefined) return ra === rb
  // a does not exist yet: resolve its directory so a symlinked directory is still caught
  const da = real(resolve(a, '..'))
  const db = real(resolve(b, '..'))
  return da !== undefined && db !== undefined && da === db && basename(a).toLowerCase() === basename(b).toLowerCase()
}
