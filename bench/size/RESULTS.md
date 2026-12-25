# App size: the same 7 functions in Blood, Nitro C++ and craby

2026-12-25. Functions: add, noop, fnv1a, isEven, greet, reverse, checkedDiv. Release builds, arm64, stripped.
Blood module: commit 5baa82d. All sizes are in bytes.

**In an app that already uses Nitro, the Blood module adds 294 KB on Android and 177 KB on iOS. The C++ module adds
156 KB and 43 KB.** craby adds 531 KB and 310 KB, but it does not need Nitro. If Nitro is counted too, craby is the
smallest of the three.

## What one module adds

| | Blood | Nitro C++ | craby (Rust) |
|---|---|---|---|
| **Android**, libraries in the APK | 294080 | 156056 | 531232 |
| Android, compressed in the APK | 116990 | 46221 | 227761 |
| **iOS**, app executable | 176768 | 42688 | 310000 |
| iOS, sum of its sections | 169354 | 42061 | 301762 |
| compared with | app with Nitro | app with Nitro | app without Nitro |

## Module and Nitro together

Compared with the app that has neither.

| | Nitro alone | Blood | Nitro C++ | craby (no Nitro) |
|---|---|---|---|---|
| Android, libraries | 1015264 | 1309344 | 1171320 | 531232 |
| Android, compressed | 260033 | 377023 | 306254 | 227761 |
| iOS, app executable | 402136 | 578904 | 444824 | 310000 |
| iOS, sum of its sections | 307832 | 477186 | 349893 | 301762 |

## Android: libraries in each APK

| library | uncompressed | compressed |
|---|---|---|
| Blood: `libbhello.so` (Blood code and runtime) | 129600 | 67629 |
| Blood: `libBloodHello.so` (generated C++ glue) | 164480 | 49362 |
| Nitro C++: `libCppHello.so` | 156056 | 46220 |
| craby: `libcxx-craby-hello.so` | 530776 | 227623 |
| Nitro: `libNitroModules.so` | 997720 | 253373 |

`libappmodules.so` also grows, by 17544 with Nitro and by 456 with craby.

APK files: no module 28856638, Nitro 29160820, Blood 29283360, Nitro C++ 29210462, craby 29088875.

## iOS

| app | executable | sum of sections |
|---|---|---|
| no module | 497448 | 340967 |
| Nitro only | 899584 | 648799 |
| Nitro + Blood | 1076352 | 818153 |
| Nitro + C++ | 942272 | 690860 |
| craby | 807448 | 642729 |

`Frameworks/` is the same size (24543804) in every app.

What the linker kept from each static library (link map):

| library | bytes |
|---|---|
| Blood: `libbhello.a` / `libBloodHello.a` (glue) | 121359 / 52960 |
| Nitro C++: `libCppHello.a` | 49103 |
| craby: `libcrabyhello-prebuilt.a` / `libCrabyHello.a` (glue) | 266908 / 26823 |

Static libraries as shipped in the package. These are not app sizes: the linker drops most of their content.

| | device arm64 | simulator | all files in the xcframework |
|---|---|---|---|
| Blood | 418104 | 416744 (arm64) | 835957 |
| craby | 2399056 | 4727776 (arm64 and x86_64) | 7128324 |

## Reading

- The glue around the Blood library is about as big as the whole C++ module. The Blood library comes on top: 130 KB on
  Android, about 121 KB on iOS. It contains the Blood runtime as well as the 7 functions; the two were not measured
  separately.
- These are the sizes of one small module. How they grow with more functions or a second module was not measured.

## Method

Six Expo apps from the same template (`examples/app` of 5baa82d), with one short `App.tsx` that calls all 7 functions.
Only the native dependencies differ. The numbers above are differences between these apps.

- Android: `assembleRelease`, arm64-v8a only. Sizes come from the zip entries of the APK, the same numbers as `unzip -lv`.
- iOS: unsigned `xcodebuild archive`, Release, device arm64. Archiving strips the executable.
- For iOS, use the section sums for small differences: the executable grows in steps of 16 KB pages.

## Caveats

- The apps were built but not started.
- The commit also contains `HybridBench`, a C++ benchmark object that is not one of the 7 functions. It is left out above.
  With it, Blood adds 328608 on Android (122564 compressed) and 212576 on iOS (sections 183792).
- 5baa82d has the old push-loop `reverse`. Replacing it with the current version makes the Linux
  host library 512 bytes larger.
- craby is built with `opt-level = "z"` (smallest size), as set in `bench/craby-module/craby-hello`. The craby speed
  figure in `bench/RESULTS.md` is from an `opt-level 3` build, so the two do not belong together.
- The Android libraries are compressed because the template sets `useLegacyPackaging: true`. Without it the APK holds
  the uncompressed size.
- Link map numbers can credit shared C++ template code to the wrong library. Use them as a guide only.
- `blood` 0.0.22 has build hash `#22a8a91f` on the Android build machine and `#609f4152` on the Mac.

## Commands

```sh
bench/size/prepare.sh "$TREE"                    # creates the apps and modules
cp bench/size/*.sh bench/size/measure.py "$TREE/"
# copy $TREE to the Linux build machine and to the Mac

# craby library, on the Mac (all targets). In m-crab, after installing its npm packages:
npx crabygen build                               # then remove m-crab/node_modules
# copy m-crab/android/src/main/jni/libs/arm64-v8a/libcrabyhello-prebuilt.a to the same path on the Linux machine

# Android, on Linux: JDK 17, NDK 27.1.12297006
export JAVA_HOME=<path to a JDK 17>
export ANDROID_NDK_HOME=<path to NDK 27.1.12297006>
./build-android.sh "$TREE"
python3 -I measure.py android "$TREE"

# iOS, on the Mac: Xcode 26.3
./build-ios.sh "$TREE"
python3 -I measure.py ios "$TREE"
```

Names in the output: `a-base` no module, `a-nitr` Nitro only, `a-bld7` Blood, `a-bldb` Blood with `HybridBench`,
`a-cpp7` Nitro C++, `a-crab` craby.

Versions: Blood 0.0.22, Nitro 0.37.2, Expo 57, React Native 0.86.3, craby 0.1.0-rc.8.
