import type { Config } from '../config.ts'
import { ANDROID_ABI } from '../layout.ts'
import { HEADER } from './header.ts'

/**
 * `app.plugin.js`, which Expo loads for the module's name in the `plugins` of `app.json`. The podspec
 * excludes x86_64 for the app too, so iOS only needs its version here.
 */
export function emitExpoPlugin({ androidMinSdk, iosDeploymentTarget }: Config): string {
  return `${HEADER}// Expo config plugin: sets what the Blood library needs in the app's android/gradle.properties, and the
// lowest iOS version of the app.

const MIN_SDK = ${androidMinSdk}
const MIN_IOS = '${iosDeploymentTarget}'

/**
 * Sets the property to what \`choose\` makes of the values it has so far. Gradle uses the last of several lines with
 * the same key, so only one stays.
 * @param {{ type: string, key?: string, value?: string }[]} properties
 * @param {(values: string[]) => string} choose
 */
function set(properties, key, choose) {
  // Expo keeps the spaces of "key = value".
  const lines = properties.filter((item) => item.type === 'property' && item.key.trim() === key)
  const value = choose(lines.map((item) => item.value.trim()))
  const [first, ...others] = lines
  if (first) Object.assign(first, { key, value })
  else properties.push({ type: 'property', key, value })
  for (const line of others) properties.splice(properties.indexOf(line), 1)
}

/** A version that is not a number, like "$(OTHER_SETTING)", is not lower. */
function isLowerThanMinIos(version) {
  const parts = (text) => String(text).replaceAll('"', '').split('.').map(Number)
  const [major, minor = 0] = parts(version)
  const [minMajor, minMinor] = parts(MIN_IOS)
  return major < minMajor || (major === minMajor && minor < minMinor)
}

/** Expo is the app's dependency, not the module's, so look for it from the app. */
function configPlugins(config) {
  const app = config._internal?.projectRoot ?? process.cwd()
  return require(require.resolve('expo/config-plugins', { paths: [app, __dirname] }))
}

function withAndroid(config, { withGradleProperties }) {
  return withGradleProperties(config, (mod) => {
    const properties = mod.modResults
    // The app or another module may ask for more.
    set(properties, 'android.minSdkVersion', (values) => String(Math.max(MIN_SDK, ...values.map((value) => Number(value) || 0))))
    // Blood has no other Android target.
    set(properties, 'reactNativeArchitectures', () => '${ANDROID_ABI}')
    // x86_64 emulators translate ${ANDROID_ABI} libraries, but only those extracted from the APK.
    set(properties, 'expo.useLegacyPackaging', () => 'true')
    return mod
  })
}

/** The app or another module may ask for a higher version. */
function withIos(config, { withPodfileProperties, withXcodeProject }) {
  // For the pods: the Podfile of Expo reads it.
  config = withPodfileProperties(config, (mod) => {
    const version = mod.modResults['ios.deploymentTarget']
    if (version === undefined || isLowerThanMinIos(version)) mod.modResults['ios.deploymentTarget'] = MIN_IOS
    return mod
  })
  // For the app itself.
  return withXcodeProject(config, (mod) => {
    for (const { buildSettings } of Object.values(mod.modResults.pbxXCBuildConfigurationSection())) {
      const version = buildSettings?.IPHONEOS_DEPLOYMENT_TARGET
      if (version !== undefined && isLowerThanMinIos(version)) buildSettings.IPHONEOS_DEPLOYMENT_TARGET = MIN_IOS
    }
    return mod
  })
}

module.exports = function withBloodModule(config) {
  const plugins = configPlugins(config)
  return withIos(withAndroid(config, plugins), plugins)
}
`
}
