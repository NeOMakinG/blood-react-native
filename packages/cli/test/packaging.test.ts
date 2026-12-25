/** The packaging files with every name and path changed. The golden files show the defaults. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseConfig } from '../src/config.ts'
import { MARKER } from '../src/emit/header.ts'
import { generate } from '../src/generate.ts'
import { parseInterface } from '../src/interface.ts'
import { helloConfig, helloInterface } from './helpers.ts'

function files(changes: Record<string, unknown>): Map<string, string> {
  const config = parseConfig(helloConfig(changes))
  return new Map(generate(config, parseInterface(helloInterface())).map((file) => [file.path, file.content]))
}

const custom = files({
  bloodDir: 'native/blood',
  prefix: 'ahello',
  headerName: 'hello-c.h',
  cxxNamespace: 'acme.hello',
  androidNamespace: 'acme.hello',
  iosModuleName: 'AcmeHello',
  package: {
    name: '@acme/hello', version: '1.2.3', description: 'It\'s "Zoë"', license: 'MIT', author: 'Zoë',
    homepage: 'https://acme.example/hello', private: false,
  },
  androidMinSdk: 30,
  iosDeploymentTarget: '18.0',
  extraHybrids: ['bench/HybridBench.cpp'],
  outputs: {
    spec: 'ts/api/Hello.nitro.ts', index: 'ts/api/hello.ts', codec: 'ts/codec.ts', nitroJson: 'config/nitro.json',
    cppHeader: 'native/HybridHello.hpp', cppSource: 'native/HybridHello.cpp', cppBridge: 'native/c/Bridge.hpp',
  },
})
const content = (path: string): string => {
  const text = custom.get(path)
  assert.ok(text !== undefined, `${path} is not in ${[...custom.keys()].join(', ')}`)
  return text
}
const includes = (path: string, ...parts: string[]): void => {
  for (const part of parts) assert.ok(content(path).includes(part), `"${part}" is not in ${path}:\n${content(path)}`)
}
const CPP = [
  'native/HybridHello.hpp', 'native/HybridHello.cpp', 'native/c/Bridge.hpp', 'native/c/hello-c.h',
  'bench/HybridBench.hpp', 'bench/HybridBench.cpp',
]
const REBUILD = 'in the source directory of the module, not in node_modules, then reinstall it in the app: ' +
  'npm uninstall @acme/hello && npm install --install-links <source directory>'

test('every file says that it is generated', () => {
  // Without it, `generate` would not dare to replace the file the next time.
  assert.deepEqual([...custom].filter(([, text]) => !text.includes(MARKER)).map(([path]) => path), [])
})

test('no file has the names of the hello module, except the Blood paths and the JS API', () => {
  for (const [path, text] of custom) {
    for (const name of ['bhello', 'bloodhello', 'BloodHello', 'blood-hello']) {
      assert.ok(!text.includes(name) && !path.includes(name), `${path} has ${name}`)
    }
  }
})

test('package.json', () => {
  const json = JSON.parse(content('package.json'))
  assert.equal(json.name, '@acme/hello')
  assert.equal(json.version, '1.2.3')
  assert.equal(json.description, 'It\'s "Zoë"')
  assert.equal(json.author, 'Zoë')
  assert.ok(!('private' in json))
  // lib/ mirrors ts/, the directory that the TypeScript files share.
  assert.equal(json.main, 'lib/api/hello')
  assert.equal(json.types, 'lib/api/hello.d.ts')
  assert.equal(json['react-native'], 'ts/api/hello')
  assert.equal(json.scripts.specs, 'nitrogen --config config/nitro.json && tsc')
  assert.equal(json.peerDependencies['react-native-nitro-modules'], '0.37.2')
  assert.deepEqual(json.peerDependenciesMeta, { expo: { optional: true } })
  for (const file of ['ts', 'config/nitro.json', 'AcmeHello.podspec', 'ios/AcmeHelloBlood.xcframework', 'bench/Bench.nitro.ts', ...CPP]) {
    assert.ok(json.files.includes(file), file)
  }
  const tsconfig = JSON.parse(content('tsconfig.json').replace(/^\/\/.*$/gm, ''))
  assert.deepEqual(tsconfig.include, ['ts'])
  assert.equal(tsconfig.compilerOptions.rootDir, 'ts')
})

test('TypeScript files in the root directory', () => {
  const root = files({ outputs: { spec: 'Hello.nitro.ts', index: 'index.ts', codec: 'codec.ts' } })
  const json = JSON.parse(root.get('package.json') ?? '')
  assert.equal(json.main, 'lib/index')
  assert.deepEqual(json.files.slice(0, 4), ['index.ts', 'Hello.nitro.ts', 'codec.ts', 'lib'])
  const tsconfig = JSON.parse((root.get('tsconfig.json') ?? '').replace(/^\/\/.*$/gm, ''))
  assert.deepEqual(tsconfig.include, ['index.ts', 'Hello.nitro.ts', 'codec.ts'])
})

test('nitro.json registers the extra hybrids', () => {
  assert.deepEqual(JSON.parse(content('config/nitro.json')).autolinking, {
    Hello: { all: { language: 'c++', implementationClassName: 'HybridHello' } },
    Bench: { all: { language: 'c++', implementationClassName: 'HybridBench' } },
  })
})

test('Android', () => {
  const sources = CPP.filter((file) => file.endsWith('.cpp'))
  includes('android/CMakeLists.txt', 'project(AcmeHello)', 'libahello.so', 'AcmeHello+autolinking.cmake', ...sources)
  includes('android/CMakeLists.txt', `is missing. "\n    "Run blood-rn build --platform android ${REBUILD}")`)
  includes('android/build.gradle', 'com.margelo.nitro.acme.hello', 'AcmeHello')
  includes('android/gradle.properties', 'AcmeHello_minSdkVersion=30')
  includes('android/src/main/cpp/cpp-adapter.cpp', 'AcmeHelloOnLoad.hpp', 'margelo::nitro::acme::hello::')
  includes(
    'android/src/main/java/com/margelo/nitro/acme/hello/AcmeHelloPackage.kt',
    'package com.margelo.nitro.acme.hello', 'class AcmeHelloPackage', 'AcmeHelloOnLoad.initializeNative()',
  )
})

test('iOS', () => {
  includes(
    'AcmeHello.podspec', 's.name         = "AcmeHello"', ':ios => "18.0"', 'ios/AcmeHelloBlood.xcframework',
    `in #{__dir__}. " \\\n    "Run blood-rn build --platform ios ${REBUILD}"\nend`,
    'nitrogen/generated/ios/AcmeHello+autolinking.rb', ...CPP.map((file) => `    "${file}",\n`),
  )
  // Both functions add to the settings, so assigning them later would drop what they added.
  const podspec = content('AcmeHello.podspec')
  const positions = ['s.pod_target_xcconfig =', 'add_nitrogen_files(s)', 'install_modules_dependencies(s)']
    .map((part) => podspec.lastIndexOf(part))
  assert.ok(positions.every((position) => position !== -1))
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b))
})

test('.gitignore and the Blood package', () => {
  includes('.gitignore', '\n/android/src/main/jniLibs/\n', '\n/ios/AcmeHelloBlood.xcframework/\n', '\n/native/blood/.blood/\n', '\n/native/blood/.blood-rn/\n')
  includes('native/blood/package.blood', 'blood_hello', 'path: ".blood-rn/rn"')
  includes('native/blood/workspace.blood', 'members: [".", ".blood-rn/rn"]')
  assert.ok(custom.has('native/blood/exports.blood'))
  assert.ok(files({ bloodDir: '.' }).get('.gitignore')?.includes('\n/.blood/\n') && files({ bloodDir: '.' }).get('.gitignore')?.includes('\n/.blood-rn/\n'))
})
