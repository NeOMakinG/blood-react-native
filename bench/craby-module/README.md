# Rust baseline with craby

`craby-hello` is the module of [`examples/hello-module`](../../examples/hello-module) written in Rust with
[craby](https://github.com/leegeunhyeok/craby) (`crabygen` 0.1.0-rc.8, the latest version on npm).
`app-integration` is an Expo app that uses it (Expo SDK 57, React Native 0.86.3).

## What was run

| check | result |
|---|---|
| `cargo test` on Linux x86_64, debug and release | 4 tests pass |
| `crabygen build`, all 7 default targets, on macOS | passes, 1m14s |
| `crabygen build`, Android arm64 only, on Linux | passes after a `craby.toml` change (problem 5) |
| Android arm64 Release app, emulator | self-test passes, 15 checks |
| Android arm64 Expo dev build (`expo-dev-client` + Metro), emulator | self-test passes |
| iOS Simulator arm64 Release app | self-test passes, 15 checks |

Not run: a physical device, an Expo dev build on iOS, Expo Go. Expo Go cannot load custom native code.

**Expo works.** `expo prebuild` and autolinking found the Android package and the podspec. No native file was edited by hand.

## Commands

```sh
npx crabygen@0.1.0-rc.8 init craby-hello   # asks 4 questions, needs git, npm, rustup and network
cd craby-hello
# edit src/NativeCrabyHello.ts (the spec)
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android \
  aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
npm install
npx crabygen                               # writes the Rust trait, cxx bridge, C++, Kotlin, Objective-C++
# edit crates/lib/src/craby_hello_impl.rs
cargo test
ANDROID_NDK_HOME=<ndk 27.1.12297006> npx crabygen build   # needs macOS with Xcode for the iOS targets

cd ../app-integration
npm install
npx expo prebuild --no-install
(cd android && ./gradlew :app:assembleRelease)            # or :app:assembleDebug for the dev build
(cd ios && pod install && xcodebuild -workspace CrabyRNExample.xcworkspace -scheme CrabyRNExample \
  -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' ARCHS=arm64 build)
```

`crabygen build` must run before the app build. Its libraries are in craby's `.gitignore`, so they are not in this repository.

## Problems and workarounds

1. `init` has no flags for its questions, so a script needs a pseudo-terminal.
2. `init` prints `yarn install` as the next step. Yarn 1.22 refuses: "Workspaces can only be enabled in private projects".
   Yarn 4 works. Here the `example` workspace is removed, `private: true` is set, and npm is used.
3. `init` adds the 7 Rust targets to the default toolchain, but `rust-toolchain.toml` pins 1.90.0, which does not get them.
   Run `rustup target add` inside the project.
4. `init` also creates a bare React Native 0.87 app in `example/` (54 files). It is removed here; `app-integration` replaces it.
5. The documentation says macOS is required. On Linux `crabygen doctor` stops with "Unsupported platform", and
   `crabygen build` fails at the first iOS target. For Android only, add `targets = ["aarch64-linux-android"]` under
   `[android]` and `targets = []` under `[ios]` in `craby.toml`. These keys are in craby's source, not in its configuration docs.
6. `cargo test` prints 4 warnings. They come from generated code and from the required `ctx` field.

## Differences from hello-module

- **No integer types.** Every number is `f64` in Rust. The module checks the i32 range by hand (`int()`).
- **Overflow is not an error by default.** craby's release profile leaves overflow checks off, so `a + b` on `i32` wraps.
  The module uses `checked_add`. Blood traps without extra code.
- **No typed errors.** A synchronous function fails with `throw!` or a panic, and JS gets an `Error` with only a message.
  `checkedDiv` therefore throws the message `DivByZero`. hello-module throws `BloodError` with a `type`, or `BloodTrap`
  with a `code`. The same in craby needs a JS wrapper written by hand.
- **Panics are caught**, as traps are in the Blood bridge. The next call works.
- **An `ArrayBuffer` argument is copied twice**, one byte at a time: once in `fromJs` and once when the generated C++
  passes the `rust::Vec` by value. From reading the code, a returned buffer is copied once more. See Speed.
- `fnv1a` becomes `fnv_1_a` in Rust. The JS name does not change.
- Each module starts a pool of 10 threads, also when it has no async function.
- craby builds 4 Android ABIs and the x86_64 simulator by default. hello-module builds arm64 only.

## Size

Bytes, stripped. `crabygen build` ran once per `opt-level` in `Cargo.toml`. All use LTO, 1 codegen unit and `panic = "unwind"`.

| | `"z"` (craby default) | `"s"` | `3` |
|---|---|---|---|
| Android arm64 `.a` | 3390732 | 3240630 | 3229582 |
| Android arm64 `.so` in the APK | 530576 | 523440 | 539416 |
| the same `.so`, compressed | 227553 | 224103 | 228757 |
| iOS Simulator arm64 `.a` | 2398768 | 2341096 | 2340408 |
| iOS device arm64 `.a` | 2399056 | 2341600 | 2340680 |

The `.a` files contain code that the linker drops, so compare the `.so`. hello-module on Android has two libraries,
`libBloodHello.so` (199008, 54934 compressed) and `libbhello.so` (129600, 67629 compressed). The first one also contains the C++
benchmark object. hello-module also needs `libNitroModules.so` (997720, 253372 compressed), which all Nitro modules in an app share.
craby needs no such library. With one module the craby app is smaller; with many modules this can turn around.

## Speed

[`RESULTS.md`](RESULTS.md) has all cases, the raw output and a profile. iOS Simulator, Apple M4, Release, `opt-level = 3`:

| | JS | Rust (craby) |
|---|---|---|
| `noop` | 10 ns | 73 ns |
| `fnv1a`, 1 MiB | 45.519 ms | 8.469 ms |

**Of the `fnv1a` time, 89% is craby's generated copy code and 11% is the hash.** The hash takes 0.96 ms. The generated C++ copies the
buffer twice, and both copies append one byte at a time with 4 calls into Rust per byte (3.76 ms per copy). With one
`memcpy` instead, the same call takes 1.02 ms. So the number measures craby's bridge, not Rust.

An earlier run with a shorter benchmark compared the opt levels: `fnv1a` took 9.679 ms with `"z"`, 8.577 ms with `"s"` and 8.625 ms with `3`.

Android was not measured: the emulator is x86_64 and translates the arm64 code.

## Lines

Counted by [`bench/loc/count.sh`](../loc/count.sh), which also has the numbers for the other modules. Without blank lines and comments:

| written by hand | lines |
|---|---|
| `crates/lib/src/craby_hello_impl.rs`, without tests | 47 |
| `src/NativeCrabyHello.ts` | 12 |

- **From `init`, kept by the author:** `src/index.ts` and `craby.toml` (7 lines), and 9 packaging files (172 lines).
  Only `package.json` was changed.
- **Generated by `crabygen`** (14 files, 967 lines with blanks): `crates/lib/src/{lib,ffi,generated}.rs`, `cpp/*`,
  `ios/CrabyHelloModuleProvider.mm`, `Package.swift`, and in `android/` `CMakeLists.txt`, `build.gradle`,
  `AndroidManifest.xml`, `OnLoad.cpp` and `CrabyHelloPackage.kt`.
- **Generated by `crabygen build`** (8 files, 6754 lines with blanks): `include/` and `src/` in `android/src/main/jni` and `ios`.

## Developer experience

- Both have a scaffold: `crabygen init`, and since milestone M5 `blood-rn init`. Both write the packaging, and one command builds every
  target. craby is still ahead on setup: it is on npm, and it builds four Android ABIs and the Intel simulator.
- craby starts from a TypeScript spec and the author implements a Rust trait, so the compiler finds a missing function.
  hello-module starts from the Blood code and generates the TypeScript.
- hello-module is ahead on types: integers, typed errors and overflow need no code from the author.
- Both can test the logic on the host without React Native.
