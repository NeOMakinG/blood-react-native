import { posix } from 'node:path'
import type { Config } from '../config.ts'
import { builtFiles, hybridHeader, hybridSpec, LIB_DIR, NITROGEN_DIR, packagingFiles, runtimeDir } from '../layout.ts'
import { usesCodec, type Model } from '../model.ts'
import { HASH_HEADER, HEADER, MARKER } from './header.ts'

/** Exact, because generated C++ only works with the Nitro version it was generated for. */
export const NITRO_VERSION = '0.37.2'

/** The generated and built C and C++ files, then those of the author's hybrids. */
export function cppFiles(config: Config): string[] {
  const { cppHeader, cppSource, cppBridge } = config.outputs
  const extra = config.extraHybrids.flatMap((source) => [hybridHeader(source), source])
  return [cppHeader, cppSource, cppBridge, builtFiles(config).header, ...extra]
}

/** What to do if the Blood library is missing. It is usually noticed in the app, whose copy of the module is not the place to build. */
export function rebuildHint(platform: 'android' | 'ios', { package: { name } }: Config): string {
  return `Run blood-rn build --platform ${platform} in the source directory of the module, not in node_modules, then reinstall ` +
    `it in the app: npm uninstall ${name} && npm install --install-links <source directory>`
}

/** The arguments of `nitrogen` when its configuration has another name than it expects. */
export function nitrogenArgs({ outputs }: Config): string[] {
  return outputs.nitroJson === 'nitro.json' ? [] : ['--config', outputs.nitroJson]
}

/** The directory that has all generated TypeScript. `lib/` mirrors it. */
function sourceDir(model: Model): string {
  const { index, spec, codec } = model.config.outputs
  const [first = [], ...others] = [index, spec, ...(usesCodec(model) ? [codec] : [])]
    .map((file) => posix.dirname(file).split('/'))
  const end = first.findIndex((part, i) => others.some((other) => other[i] !== part))
  return (end === -1 ? first : first.slice(0, end)).join('/') || '.'
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

export function emitPackageJson(model: Model): string {
  const { config } = model
  const { outputs, iosModuleName, package: info } = config
  const files = packagingFiles(config)
  const built = builtFiles(config)
  const source = sourceDir(model)
  const index = outputs.index.replace(/\.tsx?$/, '')
  const library = posix.join(LIB_DIR, posix.relative(source, index))
  return json({
    '//': `${MARKER} Change package in blood-rn.json, or add package.json to its handWritten list and keep your own.`,
    name: info.name,
    version: info.version,
    description: info.description,
    ...(info.private ? { private: true } : {}),
    main: library,
    module: library,
    types: `${library}.d.ts`,
    'react-native': index,
    source: index,
    files: [
      ...(source === '.' ? [outputs.index, outputs.spec, ...(usesCodec(model) ? [outputs.codec] : [])] : [source]),
      LIB_DIR,
      NITROGEN_DIR,
      ...cppFiles(config),
      ...config.extraHybrids.map(hybridSpec),
      files.gradle,
      files.gradleProperties,
      files.fixPrefab,
      files.cmake,
      'android/src',
      files.iosBridge,
      built.xcframework,
      files.podspec,
      files.reactNativeConfig,
      files.expoPlugin,
      outputs.nitroJson,
    ],
    scripts: {
      typecheck: 'tsc --noEmit',
      specs: [['nitrogen', ...nitrogenArgs(config)].join(' '), 'tsc'].join(' && '),
    },
    keywords: ['react-native', 'nitro', 'blood', iosModuleName],
    author: info.author,
    license: info.license,
    homepage: info.homepage,
    devDependencies: {
      '@types/react': '~19.3.0',
      nitrogen: NITRO_VERSION,
      react: '19.2.3',
      'react-native': '0.86.3',
      'react-native-nitro-modules': NITRO_VERSION,
      typescript: '~6.0.3',
    },
    peerDependencies: {
      expo: '*',
      react: '*',
      'react-native': '*',
      'react-native-nitro-modules': NITRO_VERSION,
    },
    // Only its config plugin needs Expo.
    peerDependenciesMeta: { expo: { optional: true } },
  })
}

export function emitTsconfig(model: Model): string {
  const { index, spec, codec } = model.config.outputs
  const source = sourceDir(model)
  // A module without a source directory also has its app or tests next to it.
  const include = source === '.' ? [index, spec, ...(usesCodec(model) ? [codec] : [])] : [source]
  return `${HEADER}${json({
    include,
    compilerOptions: {
      rootDir: source,
      outDir: LIB_DIR,
      declaration: true,
      target: 'esnext',
      lib: ['esnext'],
      module: 'esnext',
      moduleResolution: 'bundler',
      verbatimModuleSyntax: true,
      strict: true,
      noFallthroughCasesInSwitch: true,
      noImplicitReturns: true,
      noUncheckedIndexedAccess: true,
      noUnusedLocals: true,
      noUnusedParameters: true,
      skipLibCheck: true,
    },
  })}`
}

export function emitReactNativeConfig(): string {
  return `${HEADER}// Makes React Native link the module. Gradle and CocoaPods find their files by themselves.
module.exports = { dependency: { platforms: { android: {}, ios: {} } } }
`
}

export function emitGitignore(config: Config): string {
  const { bloodDir } = config
  const { androidLibrary, xcframework } = builtFiles(config)
  const blood = bloodDir === '.' ? '' : `/${bloodDir}`
  return `${HASH_HEADER}
# Built by \`blood-rn build\`
/${posix.dirname(posix.dirname(androidLibrary))}/
/${xcframework}/
${blood}/.blood/

# Copied by \`blood-rn sync\`, which extract, generate and build also do
/${runtimeDir(config)}/

# Built by TypeScript
/${LIB_DIR}/
*.tsbuildinfo

# Built by Gradle
/android/build/
/android/.cxx/
/android/.gradle/
/android/local.properties

node_modules/
*.tgz
.DS_Store
`
}
