import type { Config } from './config.ts'
import type { Interface } from './interface.ts'
import { packagingFiles } from './layout.ts'
import { buildModel, usesCodec } from './model.ts'
import {
  emitCMake, emitCppAdapter, emitFixPrefab, emitGradle, emitGradleProperties, emitKotlinPackage, emitManifest,
} from './emit/android.ts'
import { emitBloodPackage, emitBloodWorkspace } from './emit/blood-package.ts'
import { emitCodecTs } from './emit/codec-ts.ts'
import { emitCppBridge, emitCppHeader, emitCppSource } from './emit/cpp-glue.ts'
import { emitExpoPlugin } from './emit/expo-plugin.ts'
import { emitExports } from './emit/exports.ts'
import { emitIndexTs } from './emit/index-ts.ts'
import { emitIosBridge, emitPodspec } from './emit/ios.ts'
import { emitNitroJson } from './emit/nitro-json.ts'
import { emitNitroSpec } from './emit/nitro-spec.ts'
import { emitGitignore, emitPackageJson, emitReactNativeConfig, emitTsconfig } from './emit/npm.ts'

export interface GeneratedFile {
  /** Relative to the output directory, with "/" separators. */
  path: string
  content: string
}

/** All generated files, but not the copy of `rn` (runtime.ts). Pure: writing them is up to the CLI. */
export function generate(config: Config, iface: Interface): GeneratedFile[] {
  const model = buildModel(config, iface)
  const { outputs } = config
  const files = packagingFiles(config)
  return [
    { path: outputs.exports, content: emitExports(model) },
    { path: outputs.spec, content: emitNitroSpec(model) },
    { path: outputs.index, content: emitIndexTs(model) },
    ...(usesCodec(model) ? [{ path: outputs.codec, content: emitCodecTs() }] : []),
    { path: outputs.nitroJson, content: emitNitroJson(model) },
    { path: outputs.cppHeader, content: emitCppHeader(model) },
    { path: outputs.cppSource, content: emitCppSource(model) },
    { path: outputs.cppBridge, content: emitCppBridge(model) },
    { path: files.packageJson, content: emitPackageJson(model) },
    { path: files.tsconfig, content: emitTsconfig(model) },
    { path: files.gitignore, content: emitGitignore(config) },
    { path: files.reactNativeConfig, content: emitReactNativeConfig() },
    { path: files.expoPlugin, content: emitExpoPlugin(config) },
    { path: files.podspec, content: emitPodspec(config) },
    { path: files.iosBridge, content: emitIosBridge() },
    { path: files.cmake, content: emitCMake(config) },
    { path: files.gradle, content: emitGradle(config) },
    { path: files.fixPrefab, content: emitFixPrefab() },
    { path: files.gradleProperties, content: emitGradleProperties(config) },
    { path: files.manifest, content: emitManifest() },
    { path: files.cppAdapter, content: emitCppAdapter(config) },
    { path: files.kotlinPackage, content: emitKotlinPackage(config) },
    ...bloodPackage(config),
  ]
}

/** The part that Blood needs, before there is an interface. */
export function bloodPackage(config: Config): GeneratedFile[] {
  const files = packagingFiles(config)
  return [
    { path: files.bloodPackage, content: emitBloodPackage(config) },
    { path: files.bloodWorkspace, content: emitBloodWorkspace() },
  ]
}
