/** The generated config plugin with Expo's own code, as `expo prebuild` runs it. */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { compileModsAsync, withGradleProperties, withPodfileProperties, type ConfigPlugin } from '@expo/config-plugins'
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

/** Prebuilds an app that has these files and plugins, and returns its directory. */
async function prebuild(
  t: TestContext, platform: 'android' | 'ios', files: Record<string, string>, plugins: ConfigPlugin[],
): Promise<string> {
  const projectRoot = tempDir(t)
  const expo = { 'node_modules/expo/config-plugins.js': `module.exports = require(${EXPO_PLUGINS})` }
  for (const [path, content] of Object.entries({ ...files, ...expo })) {
    mkdirSync(dirname(join(projectRoot, path)), { recursive: true })
    writeFileSync(join(projectRoot, path), content)
  }
  let config: Parameters<ConfigPlugin>[0] = { name: 'app', slug: 'app', _internal: { projectRoot } }
  for (const plugin of plugins) config = plugin(config)
  await compileModsAsync(config, { projectRoot, platforms: [platform] })
  return projectRoot
}

/** Returns the `gradle.properties` after a prebuild. */
async function android(t: TestContext, properties: string, plugins: ConfigPlugin[]): Promise<string> {
  const root = await prebuild(t, 'android', { 'android/gradle.properties': properties }, plugins)
  return readFileSync(join(root, 'android/gradle.properties'), 'utf8').trim()
}

test('sets the three properties and keeps the others', async (t) => {
  assert.equal(await android(t, TEMPLATE, [module(t)]), `# comment
org.gradle.parallel=true
reactNativeArchitectures=arm64-v8a
expo.useLegacyPackaging=true
android.minSdkVersion=28`)
})

test('changes nothing the second time', async (t) => {
  const once = await android(t, TEMPLATE, [module(t)])
  assert.equal(await android(t, once, [module(t)]), once)
})

test('the highest minSdkVersion wins, in every order', async (t) => {
  const plugins = [module(t), module(t, { androidMinSdk: 31 })]
  assert.match(await android(t, TEMPLATE, plugins), /^android\.minSdkVersion=31$/m)
  assert.match(await android(t, TEMPLATE, plugins.reverse()), /^android\.minSdkVersion=31$/m)
  assert.match(await android(t, 'android.minSdkVersion=33', plugins), /^android\.minSdkVersion=33$/m)
  assert.match(await android(t, 'android.minSdkVersion=24', [module(t)]), /^android\.minSdkVersion=28$/m)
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
  assert.equal(await android(t, twice, [module(t)]), once)
  assert.match(await android(t, 'android.minSdkVersion=24\nandroid.minSdkVersion=36', [module(t)]), /^android\.minSdkVersion=36$/m)
  assert.match(await android(t, 'android.minSdkVersion=latest', [module(t)]), /^android\.minSdkVersion=28$/m)
})

test('has the last word over a plugin that comes later in the list', async (t) => {
  const other: ConfigPlugin = (config) => withGradleProperties(config, (mod) => {
    const abis = mod.modResults.find((item) => item.type === 'property' && item.key === 'reactNativeArchitectures')
    if (abis?.type === 'property') abis.value = 'x86_64'
    return mod
  })
  assert.match(await android(t, TEMPLATE, [module(t), other]), /^reactNativeArchitectures=arm64-v8a$/m)
  assert.match(await android(t, TEMPLATE, [other, module(t)]), /^reactNativeArchitectures=x86_64$/m)
})

/** The build settings of an Xcode project. Expo's template has the version for the project and for the app target. */
const PBXPROJ = 'ios/app.xcodeproj/project.pbxproj'
function pbxproj(settings: Record<string, string>): string {
  const configurations = Object.entries(settings).map(([id, text]) => `
    ${id} /* Release */ = {
      isa = XCBuildConfiguration;
      buildSettings = {
        ${text}
      };
      name = Release;
    };`)
  return `// !$*UTF8*$!
{
  archiveVersion = 1;
  classes = {
  };
  objectVersion = 46;
  objects = {

/* Begin XCBuildConfiguration section */${configurations.join('')}
/* End XCBuildConfiguration section */
  };
  rootObject = 83CBB9F71A601CBA00E9B192 /* Project object */;
}
`
}

interface Ios {
  /** `ios.deploymentTarget` in Podfile.properties.json. */
  pods: unknown
  /** The settings of `pbxproj`. */
  settings: string[]
}

/** Returns the iOS versions after a prebuild of an app that has these. */
async function ios(t: TestContext, before: { pods?: string; settings?: string[] }, plugins: ConfigPlugin[]): Promise<Ios> {
  const { pods, settings = ['IPHONEOS_DEPLOYMENT_TARGET = 16.4;'] } = before
  const root = await prebuild(t, 'ios', {
    [PBXPROJ]: pbxproj(Object.fromEntries(settings.map((text, i) => [`13B07F9${i}1A680F5B00A75B9A`, text]))),
    'ios/Podfile.properties.json': JSON.stringify({ 'expo.jsEngine': 'hermes', 'ios.deploymentTarget': pods }),
  }, plugins)
  const properties = JSON.parse(readFileSync(join(root, 'ios/Podfile.properties.json'), 'utf8')) as Record<string, unknown>
  assert.equal(properties['expo.jsEngine'], 'hermes')
  const text = readFileSync(join(root, PBXPROJ), 'utf8')
  return {
    pods: properties['ios.deploymentTarget'],
    settings: [...text.matchAll(/buildSettings = \{\s*(.*?)\s*\};/gs)].map((match) => match[1] ?? ''),
  }
}
const target = (version: string): string => `IPHONEOS_DEPLOYMENT_TARGET = ${version};`

test('ios: raises the version of the pods, the project and the app to the one of the module', async (t) => {
  assert.deepEqual(await ios(t, { settings: [target('16.4'), target('15.1')] }, [module(t)]), {
    pods: '17.0', settings: [target('17.0'), target('17.0')],
  })
  assert.deepEqual(await ios(t, { pods: '16.4' }, [module(t)]), { pods: '17.0', settings: [target('17.0')] })
  assert.deepEqual(await ios(t, { pods: '9.0', settings: [target('"9.0"')] }, [module(t)]), {
    pods: '17.0', settings: [target('17.0')],
  })
})

test('ios: keeps a version that is not lower, and settings without one', async (t) => {
  for (const version of ['17.0', '17.4', '26.0', '100.0']) {
    assert.deepEqual(await ios(t, { pods: version, settings: [target(version)] }, [module(t)]), {
      pods: version, settings: [target(version)],
    })
  }
  const others = [target('"$(MY_TARGET)"'), 'TVOS_DEPLOYMENT_TARGET = 15.1;']
  assert.deepEqual((await ios(t, { settings: others }, [module(t)])).settings, others)
})

test('ios: the highest version wins, in every order', async (t) => {
  const plugins = [module(t), module(t, { iosDeploymentTarget: '18.2' })]
  const highest = { pods: '18.2', settings: [target('18.2')] }
  assert.deepEqual(await ios(t, {}, plugins), highest)
  assert.deepEqual(await ios(t, {}, plugins.reverse()), highest)
})

test('ios: has the last word over a plugin that comes later in the list, like expo-build-properties', async (t) => {
  const other = (version: string): ConfigPlugin => (config) => withPodfileProperties(config, (mod) => {
    mod.modResults['ios.deploymentTarget'] = version
    return mod
  })
  assert.equal((await ios(t, {}, [module(t), other('16.4')])).pods, '17.0')
  assert.equal((await ios(t, {}, [module(t), other('18.0')])).pods, '18.0')
})
