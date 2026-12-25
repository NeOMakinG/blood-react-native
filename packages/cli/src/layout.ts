import { posix } from 'node:path'
import type { Config } from './config.ts'

/** The only Android ABI that Blood has a target for. */
export const ANDROID_ABI = 'arm64-v8a'
export const ANDROID_LIBRARIES = `android/src/main/jniLibs/${ANDROID_ABI}`

/** Where TypeScript writes what `package.json` calls `main` and `types`. */
export const LIB_DIR = 'lib'
/** Nitrogen's default output directory. */
export const NITROGEN_DIR = 'nitrogen'
/** In the Blood workspace: what `blood-rn sync` writes and git ignores. Blood's own output is in `.blood`. */
export const RUNTIME_DIR = '.blood-rn'

/** What the paths below depend on. */
type Names = Pick<Config, 'bloodDir' | 'prefix' | 'headerName' | 'androidNamespace' | 'iosModuleName'> & {
  outputs: Pick<Config['outputs'], 'cppBridge'>
}

/** The generated files whose place is fixed: npm, Gradle, CocoaPods, Expo or Blood look for them there. */
export function packagingFiles(config: Names) {
  const { bloodDir, androidNamespace, iosModuleName } = config
  return {
    packageJson: 'package.json',
    tsconfig: 'tsconfig.json',
    gitignore: '.gitignore',
    reactNativeConfig: 'react-native.config.js',
    expoPlugin: 'app.plugin.js',
    podspec: `${iosModuleName}.podspec`,
    iosBridge: 'ios/Bridge.h',
    cmake: 'android/CMakeLists.txt',
    gradle: 'android/build.gradle',
    fixPrefab: 'android/fix-prefab.gradle',
    gradleProperties: 'android/gradle.properties',
    manifest: 'android/src/main/AndroidManifest.xml',
    cppAdapter: 'android/src/main/cpp/cpp-adapter.cpp',
    kotlinPackage:
      `android/src/main/java/com/margelo/nitro/${androidNamespace.replaceAll('.', '/')}/${iosModuleName}Package.kt`,
    bloodPackage: posix.join(bloodDir, 'package.blood'),
    bloodWorkspace: posix.join(bloodDir, 'workspace.blood'),
  }
}

export function runtimeDir({ bloodDir }: Pick<Config, 'bloodDir'>): string {
  return posix.join(bloodDir, RUNTIME_DIR)
}

/** What `blood-rn build` writes. */
export function builtFiles(config: Names) {
  const { prefix, headerName, iosModuleName, outputs } = config
  return {
    /** Next to the C++ file that includes it. */
    header: posix.join(posix.dirname(outputs.cppBridge), headerName),
    androidLibrary: `${ANDROID_LIBRARIES}/lib${prefix}.so`,
    xcframework: `ios/${iosModuleName}Blood.xcframework`,
  }
}

/** `bench/HybridBench.cpp` -> `Bench`, the name under which Nitro registers it. */
export function hybridName(source: string): string {
  return posix.basename(source).slice('Hybrid'.length, -'.cpp'.length)
}

/** The header next to the source file of an extra hybrid. */
export function hybridHeader(source: string): string {
  return source.replace(/\.cpp$/, '.hpp')
}

/** Its Nitro spec, also there: `bench/HybridBench.cpp` -> `bench/Bench.nitro.ts`. */
export function hybridSpec(source: string): string {
  return posix.join(posix.dirname(source), `${hybridName(source)}.nitro.ts`)
}
