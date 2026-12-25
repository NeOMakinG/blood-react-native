# Pinned versions

Version 0.1.0 is built and tested with these versions. "Pinned" means that a file in this repository or in a generated module
fixes the exact version. Others may work, but nobody has tried them here.

## The bridge

| Tool | Version | Pinned | Where |
|---|---|---|---|
| Blood | 0.0.22 | yes | `BLOOD_VERSION` in [ci.yml](../.github/workflows/ci.yml). `blood-rn` does not check which version is installed |
| Nitro (`react-native-nitro-modules`) and nitrogen | 0.37.2 | yes | `NITRO_VERSION` in [npm.ts](../packages/cli/src/emit/npm.ts); every generated module has it as an exact peer and dev dependency |
| Expo SDK | 57 (`expo` 57.0.34) | in the lockfile | [examples/app](../examples/app/package.json) |
| React Native | 0.86.3 | yes | same |
| React | 19.2.3 | yes | same |
| TypeScript | 6.0.3 | in the lockfile | [packages/cli](../packages/cli/package.json), the example module and app |

Blood is pre-alpha and documents the encoding of `bind.Pack` as unversioned. Nitro's generated C++ has to match its runtime. That is why these
two are exact: the app must install `react-native-nitro-modules@0.37.2` with `--save-exact`
([packaging.md](packaging.md#installing-a-module-into-an-app)).

## Build tools

| Tool | Needed | Tested with |
|---|---|---|
| Node | 22.13 or newer (React Native 0.86.3 asks for it; the CLI alone accepts 22) | the newest 22.x in CI |
| Clang, on Linux | 16 or newer, for everything that Blood compiles for the host | CI: the clang of `ubuntu-24.04` |
| Android NDK | r27 or newer for the Blood library | 27.1.12297006, the default of React Native 0.86.3, in [bench/size](../bench/size/RESULTS.md). CI uses the newest one of its runner |
| JDK | 17 or newer | 17 (Temurin in CI) |
| Gradle | nothing to install: `expo prebuild` writes a wrapper | 9.3.1, the version in the wrapper of Expo SDK 57 |
| Android SDK | compile and target SDK 36, the defaults of React Native 0.86.3 | same |
| Xcode | 26 | 26.3. CI uses the newest 26.x of `macos-15` |
| CocoaPods | yes, for iOS | no version is pinned or recorded; CI uses the one of `macos-15` |

CI does not pin the versions that it takes from its runners, so they change when GitHub updates the images.

## Platforms

| Platform | Lowest version | Architectures | Tested on |
|---|---|---|---|
| Android | API 28 | arm64-v8a only | x86_64 emulator with API 35, which translates arm64; one real phone (Android 16, arm64) |
| iOS | 17.0 | arm64 devices, arm64 simulator | simulator, with Xcode 26.3 |

The self-test (33 checks) and the benchmark ran on one real Android phone (one model, Android 16, arm64); nothing was tested on an iPhone or on other Android devices. The module needs the New Architecture and a development build; Expo Go cannot load it.

## Known not to work

| Combination | Why |
|---|---|
| Expo SDK 58 with Xcode 26.3 | it compiles `ExpoModulesJSI` from source and needs the Swift of Xcode 26.4 or newer. SDK 58 with a newer Xcode has not been tried |
| iOS 16 | Blood builds its iOS libraries for 17.0, and has no option for an older one |
| x86_64 and 32-bit Android, the simulator of Intel Macs | Blood has no such target |
| Clang 15 or older, NDK r26 or older | `blood-rn` refuses them |

Nitro 1.0 is in alpha and has breaking changes ([ADR 0001](adr/0001-nitro-over-turbomodule.md)). The bridge has not been moved to it, so
treat it as not working.

More problems and their workarounds are in [known-issues.md](known-issues.md).

## Changing a version

1. Change the version in the files above, and in the READMEs that name it.
2. Run every test in [CONTRIBUTING.md](../CONTRIBUTING.md#tests), and build the example app for both platforms.
3. For Blood, look at `packed_tests.blood` and the C tests of the example first: they compare exact bytes and fail if the encoding changed. For Nitro,
   regenerate `nitrogen/` in the example module and read the diff.
4. Update this page.
