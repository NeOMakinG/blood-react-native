/** The generated config plugin with Expo's own code, as `expo prebuild` runs it. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { compileModsAsync, withGradleProperties, type ConfigPlugin } from '@expo/config-plugins'
import { parseConfig } from '../src/config.ts'
import { emitExpoPlugin } from '../src/emit/expo-plugin.ts'
import { helloConfig, tempDir } from './helpers.ts'

const require = createRequire(import.meta.url)
const EXPO_PLUGINS = JSON.stringify(require.resolve('@expo/config-plugins'))

/** What Expo's template has. */
const TEMPLATE = `# comment
org.gradle.parallel=true
reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64
expo.useLegacyPackaging=false`

function module(t: TestContext, changes: Record<string, unknown> = {}): ConfigPlugin {
  // Outside of the app, like a `file:` dependency, so that it cannot find Expo by itself.
  const file = join(tempDir(t), 'app.plugin.js')
  writeFileSync(file, emitExpoPlugin(parseConfig(helloConfig(changes))))
  return require(file) as ConfigPlugin
}

/** Prebuilds an app that has these plugins, and returns its `gradle.properties`. */
async function prebuild(t: TestContext, properties: string, plugins: ConfigPlugin[]): Promise<string> {
  const projectRoot = tempDir(t)
  const file = join(projectRoot, 'android/gradle.properties')
  mkdirSync(join(projectRoot, 'android'))
  writeFileSync(file, properties)
  mkdirSync(join(projectRoot, 'node_modules/expo'), { recursive: true })
  writeFileSync(join(projectRoot, 'node_modules/expo/config-plugins.js'), `module.exports = require(${EXPO_PLUGINS})`)
  let config: Parameters<ConfigPlugin>[0] = { name: 'app', slug: 'app', _internal: { projectRoot } }
  for (const plugin of plugins) config = plugin(config)
  await compileModsAsync(config, { projectRoot, platforms: ['android'] })
  return readFileSync(file, 'utf8').trim()
}

test('sets the three properties and keeps the others', async (t) => {
  assert.equal(await prebuild(t, TEMPLATE, [module(t)]), `# comment
org.gradle.parallel=true
reactNativeArchitectures=arm64-v8a
expo.useLegacyPackaging=true
android.minSdkVersion=28`)
})

test('changes nothing the second time', async (t) => {
  const once = await prebuild(t, TEMPLATE, [module(t)])
  assert.equal(await prebuild(t, once, [module(t)]), once)
})

test('the highest minSdkVersion wins, in every order', async (t) => {
  const plugins = [module(t), module(t, { androidMinSdk: 31 })]
  assert.match(await prebuild(t, TEMPLATE, plugins), /^android\.minSdkVersion=31$/m)
  assert.match(await prebuild(t, TEMPLATE, plugins.reverse()), /^android\.minSdkVersion=31$/m)
  assert.match(await prebuild(t, 'android.minSdkVersion=33', plugins), /^android\.minSdkVersion=33$/m)
  assert.match(await prebuild(t, 'android.minSdkVersion=24', [module(t)]), /^android\.minSdkVersion=28$/m)
})

test('a property that is there twice: one stays, and the highest minSdkVersion', async (t) => {
  const twice = `android.minSdkVersion=33
reactNativeArchitectures=x86
# comment
android.minSdkVersion = 24
reactNativeArchitectures = x86_64
expo.useLegacyPackaging=true
expo.useLegacyPackaging=false`
  const once = `android.minSdkVersion=33
reactNativeArchitectures=arm64-v8a
# comment
expo.useLegacyPackaging=true`
  assert.equal(await prebuild(t, twice, [module(t)]), once)
  assert.match(await prebuild(t, 'android.minSdkVersion=24\nandroid.minSdkVersion=36', [module(t)]), /^android\.minSdkVersion=36$/m)
  assert.match(await prebuild(t, 'android.minSdkVersion=latest', [module(t)]), /^android\.minSdkVersion=28$/m)
})

test('has the last word over a plugin that comes later in the list', async (t) => {
  const other: ConfigPlugin = (config) => withGradleProperties(config, (mod) => {
    const abis = mod.modResults.find((item) => item.type === 'property' && item.key === 'reactNativeArchitectures')
    if (abis?.type === 'property') abis.value = 'x86_64'
    return mod
  })
  assert.match(await prebuild(t, TEMPLATE, [module(t), other]), /^reactNativeArchitectures=arm64-v8a$/m)
  assert.match(await prebuild(t, TEMPLATE, [other, module(t)]), /^reactNativeArchitectures=x86_64$/m)
})
