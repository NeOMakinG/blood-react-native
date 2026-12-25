import { realpathSync } from 'node:fs'
import { basename, posix, resolve } from 'node:path'
import { builtFiles, hybridHeader, hybridName, LIB_DIR, NITROGEN_DIR, packagingFiles, runtimeDir } from './layout.ts'
import { isAndroidKeyword, isCmakeTarget, isKeyword, isSystemLibrary, isTakenModuleName } from './names.ts'
import { Problems, show, type JsonObject } from './problems.ts'

/** Where each generated file goes, relative to the directory of `blood-rn.json`. */
export interface Outputs {
  /** The `@export` functions, compiled with the Blood package. */
  exports: string
  /** The Nitro spec. Nitrogen only finds files named `*.nitro.ts`. */
  spec: string
  /** The typed wrapper that apps import. */
  index: string
  /** What the wrapper packs and unpacks with. Only written if the service uses such types. */
  codec: string
  nitroJson: string
  /** The C++ class that implements the spec. Nitrogen includes it as `Hybrid<moduleName>.hpp`. */
  cppHeader: string
  cppSource: string
  /** The call protocol the class uses; needs no Nitro, so it can be tested on its own. */
  cppBridge: string
}

/** What `package.json` says about the module. The podspec reads it from there. */
export interface PackageInfo {
  name: string
  version: string
  description: string
  license: string
  author: string | undefined
  homepage: string | undefined
  /** npm refuses to publish a private package. */
  private: boolean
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
  package: PackageInfo
  androidMinSdk: number
  iosDeploymentTarget: string
  /** C++ files of hand-written hybrid objects, `Hybrid<Name>.cpp`, each with its header next to it. */
  extraHybrids: string[]
  /** Generated files that the author has replaced: the CLI leaves them alone. */
  handWritten: string[]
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
  'cxxNamespace', 'androidNamespace', 'iosModuleName', 'package', 'androidMinSdk', 'iosDeploymentTarget',
  'extraHybrids', 'handWritten', 'outputs',
]
const PACKAGE_KEYS: readonly (keyof PackageInfo)[] = [
  'name', 'version', 'description', 'license', 'author', 'homepage', 'private',
]
const OUTPUT_KEYS: readonly (keyof Outputs)[] = [
  'exports', 'spec', 'index', 'codec', 'nitroJson', 'cppHeader', 'cppSource', 'cppBridge',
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

const NPM_NAME = /^(?=.{1,214}$)(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/
/** One line without control characters. JSON escapes the rest. */
const LINE = /^[^\p{C}\p{Zl}\p{Zp}]+$/u
const LICENSE = /^[A-Za-z0-9.+() -]+$/
const URL = /^https?:\/\/[^\s"'<>\\]+$/
const HYBRID = /^Hybrid[A-Z][A-Za-z0-9]*\.cpp$/

/** What a generated `package.json` depends on, so that the module cannot have the same name. */
const OWN_DEPENDENCIES = [
  '@types/react', 'expo', 'nitrogen', 'react', 'react-native', 'react-native-nitro-modules', 'typescript',
]

/** The oldest Android that Blood's libraries run on. */
const MIN_ANDROID_SDK = 28
/** The iOS that Blood builds its libraries for. It has no option for an older one. */
const MIN_IOS = '17.0'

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
  if (isTakenModuleName(moduleName)) {
    problems.add('moduleName', `"${moduleName}" is reserved, pick another name`)
  }

  const bloodDir = path(problems, 'bloodDir', raw['bloodDir'], 'directory')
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
      const reserved = NITRO_RESERVED.includes(part) || isKeyword(part)
      if (reserved || (key === 'androidNamespace' && isAndroidKeyword(part))) {
        problems.add(key, `"${part}" is reserved`)
      }
    }
  }
  if (isCmakeTarget(iosModuleName)) problems.add('iosModuleName', `"${iosModuleName}" is reserved by CMake`)
  // Android loads both lib<prefix>.so and lib<iosModuleName>.so into the app.
  for (const [key, value] of Object.entries({ prefix, iosModuleName })) {
    if (isSystemLibrary(value)) problems.add(key, `lib${value}.so clashes with a library of Android or React Native`)
  }
  if (prefix !== '' && prefix.toLowerCase() === iosModuleName.toLowerCase()) {
    problems.add('prefix', 'must differ from iosModuleName: each names an Android library')
  }

  const androidMinSdk = raw['androidMinSdk'] ?? MIN_ANDROID_SDK
  if (!Number.isInteger(androidMinSdk) || (androidMinSdk as number) < MIN_ANDROID_SDK) {
    problems.add('androidMinSdk', `expected an API level from ${MIN_ANDROID_SDK}, got ${show(androidMinSdk)}`)
  }
  const iosDeploymentTarget = text('iosDeploymentTarget', /^\d{1,3}\.\d{1,3}$/, 'an iOS version like "17.0"', MIN_IOS)
  if (iosDeploymentTarget !== '' && compareVersions(iosDeploymentTarget, MIN_IOS) < 0) {
    problems.add('iosDeploymentTarget', `must be at least ${MIN_IOS}, got "${iosDeploymentTarget}"`)
  }

  const config: Config = {
    moduleName, bloodDir, service, layer, prefix, rtPrefix, headerName, cxxNamespace, androidNamespace, iosModuleName,
    package: parsePackage(problems, raw['package'] ?? {}, service, iosModuleName),
    androidMinSdk: androidMinSdk as number,
    iosDeploymentTarget,
    extraHybrids: paths(problems, 'extraHybrids', raw['extraHybrids']),
    handWritten: paths(problems, 'handWritten', raw['handWritten']),
    outputs: parseOutputs(problems, raw['outputs'] ?? {}, bloodDir, moduleName),
  }
  checkHybrids(problems, config)
  checkFiles(problems, config, locations)
  problems.throwIfAny()
  return config
}

function parsePackage(problems: Problems, value: unknown, service: string, iosModuleName: string): PackageInfo {
  const raw = problems.object('package', value, PACKAGE_KEYS) ?? {}
  const text = (key: keyof PackageInfo, pattern: RegExp, expected: string, fallback: string): string =>
    problems.string(`package.${key}`, raw[key] ?? fallback, pattern, expected) ?? ''
  const optional = (key: keyof PackageInfo, pattern: RegExp, expected: string): string | undefined =>
    raw[key] === undefined ? undefined : problems.string(`package.${key}`, raw[key], pattern, expected)

  // BloodHello -> blood-hello
  const fallback = iosModuleName.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '-').toLowerCase()
  const name = text('name', NPM_NAME, 'an npm package name like "blood-hello"', fallback || 'x')
  if (OWN_DEPENDENCIES.includes(name)) problems.add('package.name', `the module depends on "${name}" itself`)
  const version = text('version', VERSION, 'a version like "1.2.3"', '0.0.1')
  if (/^0\.0\.0(-|$)/.test(version)) problems.add('package.version', 'must be higher than 0.0.0, which CocoaPods refuses')
  const isPrivate = raw['private'] ?? true
  if (typeof isPrivate !== 'boolean') problems.add('package.private', `expected true or false, got ${show(isPrivate)}`)
  return {
    name,
    version,
    description: text('description', LINE, 'one line of text', `The Blood service ${service} for React Native`),
    license: text('license', LICENSE, 'an SPDX license like "MIT"', 'UNLICENSED'),
    author: optional('author', LINE, 'one line of text'),
    homepage: optional('homepage', URL, 'an http(s) address'),
    private: isPrivate === true,
  }
}

function checkHybrids(problems: Problems, { extraHybrids, moduleName }: Config): void {
  const names = new Set([moduleName])
  for (const source of extraHybrids) {
    if (!HYBRID.test(posix.basename(source))) {
      problems.add('extraHybrids', `expected a C++ file like "cpp/HybridCamera.cpp", got "${source}"`)
      continue
    }
    const name = hybridName(source)
    if (names.has(name)) problems.add('extraHybrids', `there are two hybrid objects named "${name}"`)
    names.add(name)
  }
}

/** Every file has one writer: a generated file, a built one, the author's hybrids and the inputs never meet. */
function checkFiles(problems: Problems, config: Config, locations: Locations): void {
  const generated = [
    ...Object.entries(config.outputs).map(([key, file]) => [`outputs.${key}`, file] as const),
    ...Object.values(packagingFiles(config)).map((file) => ['', file] as const),
  ]
  const all = [
    ...generated,
    ['headerName', builtFiles(config).header] as const,
    ...config.extraHybrids.flatMap((file) => [['extraHybrids', file], ['extraHybrids', hybridHeader(file)]] as const),
  ]
  // Lower case, because macOS disks usually do not tell `Nitro.json` from `nitro.json`.
  const seen = new Map<string, string>()
  for (const [key, file] of all) {
    if (file === '' || file === '.') continue
    const other = seen.get(file.toLowerCase())
    if (other !== undefined && key !== '') {
      problems.add(key, other === '' ? `${file} is another generated file` : `same file as ${other}: ${file}`)
    } else if (other !== undefined && other !== '') {
      problems.add(other, `${file} is another generated file`)
    }
    seen.set(file.toLowerCase(), key)
  }
  for (const [key, file] of generated) {
    if (['node_modules', LIB_DIR, NITROGEN_DIR].includes(file.split('/', 1)[0] ?? '')) {
      problems.add(key, `${file} is in a directory that other tools write`)
    }
    if (file.startsWith(`${runtimeDir(config)}/`)) problems.add(key, `${file} is in the directory of the bridge's Blood library`)
    const target = resolve(locations.outDir, file)
    for (const input of [locations.config, locations.interface]) {
      if (sameFile(target, resolve(input))) problems.add(key, `${key === '' ? `${file} ` : ''}would overwrite the input file ${input}`)
    }
  }
}

/** Negative if `a` is the lower version. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [a.split('.').map(Number), b.split('.').map(Number)]
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

function parseOutputs(problems: Problems, value: unknown, bloodDir: string, moduleName: string): Outputs {
  const raw: JsonObject = problems.object('outputs', value, OUTPUT_KEYS) ?? {}
  const output = (key: keyof Outputs, fallback: string): string =>
    path(problems, `outputs.${key}`, raw[key] ?? fallback)
  const outputs: Outputs = {
    exports: output('exports', posix.join(bloodDir, 'exports.blood')),
    spec: output('spec', `src/specs/${moduleName}.nitro.ts`),
    index: output('index', 'src/index.ts'),
    codec: output('codec', 'src/codec.ts'),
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
  return outputs
}

function paths(problems: Problems, where: string, value: unknown = []): string[] {
  if (!Array.isArray(value)) {
    problems.add(where, `expected a list of paths, got ${show(value)}`)
    return []
  }
  const list = value.map((item) => path(problems, where, item)).filter((file) => file !== '')
  if (new Set(list).size < list.length) problems.add(where, 'has the same path twice')
  return list
}

/** A normalized relative path that stays inside the project, without a "/" at its end. */
function path(problems: Problems, where: string, value: unknown, kind: 'file' | 'directory' = 'file'): string {
  if (typeof value !== 'string' || !PATH.test(value)) {
    problems.add(where, `expected a relative path of letters, digits and _ . / @ + -, got ${show(value)}`)
    return ''
  }
  const normal = posix.normalize(value)
  if (posix.isAbsolute(normal) || normal === '..' || normal.startsWith('../')) {
    problems.add(where, `must stay inside the directory of the config file, got ${show(value)}`)
  } else if (kind === 'file' && (normal === '.' || normal.endsWith('/'))) {
    problems.add(where, `expected a file, got the directory ${show(value)}`)
  }
  return normal.replace(/(?<=.)\/$/, '')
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
