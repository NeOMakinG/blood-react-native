import { posix } from 'node:path'
import type { Config } from '../config.ts'
import { ANDROID_ABI, builtFiles, hybridHeader, NITROGEN_DIR, packagingFiles } from '../layout.ts'
import { HASH_HEADER, HEADER, MARKER } from './header.ts'
import { rebuildHint } from './npm.ts'

/** A path of the module, seen from `android/`, where Gradle and CMake run. */
const fromAndroid = (file: string): string => posix.relative('android', file) || '.'

/** Builds the generated C++ and links it to the Blood library, which is already built. */
export function emitCMake(config: Config): string {
  const { iosModuleName, outputs, extraHybrids } = config
  const { androidLibrary, header } = builtFiles(config)
  const sources = [packagingFiles(config).cppAdapter, outputs.cppSource, ...extraHybrids]
  const headers = [outputs.cppHeader, outputs.cppBridge, header, ...extraHybrids.map(hybridHeader)]
  const directories = [...new Set(headers.map((file) => posix.dirname(file)))]
  const list = (files: string[]): string => files.map((file) => `        ${fromAndroid(file)}\n`).join('')
  return `${HASH_HEADER}cmake_minimum_required(VERSION 3.9.0)
project(${iosModuleName})

set(PACKAGE_NAME ${iosModuleName})
set(CMAKE_VERBOSE_MAKEFILE ON)
set(CMAKE_CXX_STANDARD 20)

# The Blood library. Gradle packs it into the app from jniLibs.
set(BLOOD_LIBRARY "\${CMAKE_SOURCE_DIR}/${fromAndroid(androidLibrary)}")
if(NOT ANDROID_ABI STREQUAL "${ANDROID_ABI}")
  message(FATAL_ERROR "${iosModuleName} cannot be built for \${ANDROID_ABI}: Blood only supports ${ANDROID_ABI} "
    "on Android. Add the module to the plugins of app.json and run prebuild again, or set "
    "reactNativeArchitectures=${ANDROID_ABI} in gradle.properties. With expo run:android also pass --all-arch, "
    "otherwise Expo builds for the ABI of the connected emulator.")
endif()
if(NOT EXISTS "\${BLOOD_LIBRARY}")
  message(FATAL_ERROR "\${BLOOD_LIBRARY} is missing. "
    "${rebuildHint('android', config)}")
endif()

add_library(\${PACKAGE_NAME} SHARED
${list(sources)})

add_library(\${PACKAGE_NAME}-blood SHARED IMPORTED)
set_target_properties(\${PACKAGE_NAME}-blood PROPERTIES IMPORTED_LOCATION "\${BLOOD_LIBRARY}")

# The files that nitrogen generated
include(\${CMAKE_SOURCE_DIR}/../${NITROGEN_DIR}/generated/android/${iosModuleName}+autolinking.cmake)

include_directories(
${list(directories)})

find_library(LOG_LIB log)

target_link_libraries(
        \${PACKAGE_NAME}
        \${PACKAGE_NAME}-blood
        \${LOG_LIB}
        android
)
`
}

/** The Gradle file of Nitro's module template. */
export function emitGradle({ iosModuleName, androidNamespace }: Config): string {
  return `${HEADER}buildscript {
  repositories {
    google()
    mavenCentral()
  }

  dependencies {
    classpath "com.android.tools.build:gradle:9.3.1"
  }
}

def reactNativeArchitectures() {
  def value = rootProject.getProperties().get("reactNativeArchitectures")
  return value ? value.split(",") : ["armeabi-v7a", "x86", "x86_64", "arm64-v8a"]
}

def isNewArchitectureEnabled() {
  return rootProject.hasProperty("newArchEnabled") && rootProject.getProperty("newArchEnabled") == "true"
}

apply plugin: "com.android.library"
apply plugin: 'org.jetbrains.kotlin.android'
apply from: '../${NITROGEN_DIR}/generated/android/${iosModuleName}+autolinking.gradle'
apply from: "./fix-prefab.gradle"

if (isNewArchitectureEnabled()) {
  apply plugin: "com.facebook.react"
}

def getExtOrDefault(name) {
  return rootProject.ext.has(name) ? rootProject.ext.get(name) : project.properties["${iosModuleName}_" + name]
}

def getExtOrIntegerDefault(name) {
  return rootProject.ext.has(name) ? rootProject.ext.get(name) : (project.properties["${iosModuleName}_" + name]).toInteger()
}

android {
  namespace "com.margelo.nitro.${androidNamespace}"

  ndkVersion getExtOrDefault("ndkVersion")
  compileSdkVersion getExtOrIntegerDefault("compileSdkVersion")

  defaultConfig {
    minSdkVersion getExtOrIntegerDefault("minSdkVersion")
    targetSdkVersion getExtOrIntegerDefault("targetSdkVersion")
    buildConfigField "boolean", "IS_NEW_ARCHITECTURE_ENABLED", isNewArchitectureEnabled().toString()

    externalNativeBuild {
      cmake {
        cppFlags "-frtti -fexceptions -Wall -Wextra -fstack-protector-all"
        arguments "-DANDROID_STL=c++_shared", "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON"
        abiFilters (*reactNativeArchitectures())

        buildTypes {
          debug {
            cppFlags "-O1 -g"
          }
          release {
            cppFlags "-O2"
          }
        }
      }
    }
  }

  externalNativeBuild {
    cmake {
      path "CMakeLists.txt"
    }
  }

  packagingOptions {
    excludes = [
            "META-INF",
            "META-INF/**",
            "**/libc++_shared.so",
            "**/libNitroModules.so",
            "**/libfbjni.so",
            "**/libjsi.so",
            "**/libfolly_json.so",
            "**/libfolly_runtime.so",
            "**/libglog.so",
            "**/libhermes.so",
            "**/libhermes-executor-debug.so",
            "**/libhermes_executor.so",
            "**/libreactnative.so",
            "**/libreactnativejni.so",
            "**/libturbomodulejsijni.so",
            "**/libreact_nativemodule_core.so",
            "**/libjscexecutor.so"
    ]
  }

  buildFeatures {
    buildConfig true
    prefab true
  }

  buildTypes {
    release {
      minifyEnabled false
    }
  }

  lintOptions {
    disable "GradleCompatible"
  }

  compileOptions {
    sourceCompatibility JavaVersion.VERSION_1_8
    targetCompatibility JavaVersion.VERSION_1_8
  }

  sourceSets {
    main {
      if (isNewArchitectureEnabled()) {
        java.srcDirs += [
          // React Codegen files
          "\${project.buildDir}/generated/source/codegen/java"
        ]
      }
    }
  }
}

repositories {
  mavenCentral()
  google()
}

dependencies {
  // For < 0.71, this will be from the local maven repo
  // For > 0.71, this will be replaced by \`com.facebook.react:react-android:$version\` by react gradle plugin
  //noinspection GradleDynamicVersion
  implementation "com.facebook.react:react-native:+"

  // Add a dependency on NitroModules
  implementation project(":react-native-nitro-modules")
}
`
}

/** From Nitro's module template. */
export function emitFixPrefab(): string {
  return `${HEADER}tasks.configureEach { task ->
  // Make sure that we generate our prefab publication file only after having built the native library
  // so that not a header publication file, but a full configuration publication will be generated, which
  // will include the .so file

  def prefabConfigurePattern = ~/^prefab(.+)ConfigurePackage$/
  def matcher = task.name =~ prefabConfigurePattern
  if (matcher.matches()) {
    def variantName = matcher[0][1]
    task.outputs.upToDateWhen { false }
    task.dependsOn("externalNativeBuild\${variantName}")
  }
}

afterEvaluate {
  def abis = reactNativeArchitectures()
  rootProject.allprojects.each { proj ->
    if (proj === rootProject) return

    def dependsOnThisLib = proj.configurations.findAll { it.canBeResolved }.any { config ->
      config.dependencies.any { dep ->
        dep.group == project.group && dep.name == project.name
      }
    }
    if (!dependsOnThisLib && proj != project) return

    if (!proj.plugins.hasPlugin('com.android.application') && !proj.plugins.hasPlugin('com.android.library')) {
      return
    }

    def variants = proj.android.hasProperty('applicationVariants') ? proj.android.applicationVariants : proj.android.libraryVariants
    // Touch the prefab_config.json files to ensure that in ExternalNativeJsonGenerator.kt we will re-trigger the prefab CLI to
    // generate a libnameConfig.cmake file that will contain our native library (.so).
    // See this condition: https://cs.android.com/android-studio/platform/tools/base/+/mirror-goog-studio-main:build-system/gradle-core/src/main/java/com/android/build/gradle/tasks/ExternalNativeJsonGenerator.kt;l=207-219?q=createPrefabBuildSystemGlue
    variants.all { variant ->
      def variantName = variant.name
      abis.each { abi ->
        def searchDir = new File(proj.projectDir, ".cxx/\${variantName}")
        if (!searchDir.exists()) return
        def matches = []
        searchDir.eachDir { randomDir ->
          def prefabFile = new File(randomDir, "\${abi}/prefab_config.json")
          if (prefabFile.exists()) matches << prefabFile
        }
        matches.each { prefabConfig ->
          prefabConfig.setLastModified(System.currentTimeMillis())
        }
      }
    }
  }
}
`
}

/** For apps that do not set these themselves. */
export function emitGradleProperties({ iosModuleName, androidMinSdk }: Config): string {
  return `${HASH_HEADER}${iosModuleName}_kotlinVersion=2.1.21
${iosModuleName}_minSdkVersion=${androidMinSdk}
${iosModuleName}_targetSdkVersion=36
${iosModuleName}_compileSdkVersion=36
${iosModuleName}_ndkVersion=29.0.14206865
`
}

export function emitManifest(): string {
  return `<!-- ${MARKER} -->
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
</manifest>
`
}

/** Registers the hybrid objects of `nitro.json` when Android loads the library. */
export function emitCppAdapter({ iosModuleName, cxxNamespace }: Config): string {
  return `${HEADER}#include <jni.h>
#include <fbjni/fbjni.h>
#include "${iosModuleName}OnLoad.hpp"

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, []() {
    margelo::nitro::${cxxNamespace.replaceAll('.', '::')}::registerAllNatives();
  });
}
`
}

/** The package that React Native's autolinking finds. It has no modules, and only loads the library. */
export function emitKotlinPackage({ iosModuleName, androidNamespace }: Config): string {
  return `${HEADER}package com.margelo.nitro.${androidNamespace}

import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.BaseReactPackage

class ${iosModuleName}Package : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = null

    override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider { HashMap() }

    companion object {
        init {
            ${iosModuleName}OnLoad.initializeNative()
        }
    }
}
`
}
