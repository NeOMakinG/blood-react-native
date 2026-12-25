import type { Config } from '../config.ts'
import { ANDROID_ABI } from '../layout.ts'
import { HEADER } from './header.ts'

/**
 * `app.plugin.js`, which Expo loads for the module's name in the `plugins` of `app.json`. iOS needs
 * nothing here: the podspec excludes x86_64 for the app too.
 */
export function emitExpoPlugin({ androidMinSdk }: Config): string {
  return `${HEADER}// Expo config plugin: sets what the Blood library needs in the app's android/gradle.properties.

const MIN_SDK = ${androidMinSdk}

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

/** Expo is the app's dependency, not the module's, so look for it from the app. */
function configPlugins(config) {
  const app = config._internal?.projectRoot ?? process.cwd()
  return require(require.resolve('expo/config-plugins', { paths: [app, __dirname] }))
}

module.exports = function withBloodModule(config) {
  return configPlugins(config).withGradleProperties(config, (mod) => {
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
`
}
