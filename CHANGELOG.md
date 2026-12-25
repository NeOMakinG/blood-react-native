# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Before 1.0, any version can change the configuration, the
generated code and the interface JSON.

## [0.1.0] - 2026-12-25

The first version with a generator. Milestones M0 to M3 and M5 are done; M4 (async and callbacks) is not.
This is a pre-release: the project is pre-alpha, and so is Blood itself (0.0.x, with no backward compatibility before 1.0).

**Not yet safe to assume that an iOS app built on this passes App Store review:** Blood's iOS libraries, and the final
Release simulator binary of the example app, import the private symbols `__ulock_wait` and `__ulock_wake` (Blood issue #2856).

It needs Blood 0.0.22, Nitro 0.37.2 and Expo SDK 57 ([docs/pinned-versions.md](docs/pinned-versions.md)). It was tested on an Android
emulator and the iOS Simulator, and its self-test and call times were run and measured on one real Android phone (one model); no iPhone was tested.

### Added

**M0: decision**

- Nitro Modules as the JSI layer ([ADR 0001](docs/adr/0001-nitro-over-turbomodule.md)).

**M1: one call, by hand**

- `add(a, b)` from Blood through the C ABI and Nitro to JS, on Android (arm64 shared library) and iOS (static xcframework).
- Traps become JS errors, and numbers that are not 32-bit integers are refused.
- The example app, CI for both platforms, and the list of [known issues](docs/known-issues.md).

**M2: the generator**

- `@derive(rn.Module)` for Blood services: describes the service as JSON and converts arguments, results and errors.
- `blood-rn extract` and `blood-rn generate`, with `--check` for CI: C exports, C++ class, Nitro spec, typed TypeScript wrapper.
- 8, 16 and 32-bit integers, floats, `bool`, `str`, and `ArrayBuffer` in both directions; a direct `ArrayBuffer` input is not copied (values inside structs and lists are).
- `BloodError` for `fails { ... }` and `BloodTrap` for traps ([docs/errors.md](docs/errors.md)).
- Results of any size: a large one is stored per thread and fetched, and the operation runs only once.
- A runtime prefix per module, so that several Blood libraries can be linked into one program.

**M3: composed types**

- Structs, enums without payloads, `Vec<T>`, `Option<T>`, and `i64`/`u64` as `bigint` ([docs/type-mapping.md](docs/type-mapping.md)).
- Version 2 of the [interface JSON](docs/interface-schema.md). Version 1 is still read.
- A self-test with 33 checks in the example app.
- Comparisons with hand-written Nitro C++ and craby (Rust): speed, size, lines of code, safety, and what a trap leaves behind
  ([bench/RESULTS.md](bench/RESULTS.md)).

**M5: packaging**

- `blood-rn init`, `sync`, `build` and `all`: from an empty directory to a module that an Expo app can install
  ([docs/packaging.md](docs/packaging.md)).
- Generated `package.json`, Gradle, CMake, podspec and autolinking files, and an Expo config plugin that sets the ABI and the lowest OS versions.
- `handWritten` in `blood-rn.json`, to keep your own version of a generated file. The CLI does not overwrite files that it has not written, and
  does not write through symbolic links.
- Checks for clang 16+ on Linux and NDK r27+ before a build.
- `scripts/pack-cli.sh`, which builds a tarball of the CLI and tests that it installs. CI keeps the tarball as an artifact.

### Changed

- The lowest iOS version of a module is 17.0, because Blood builds its iOS libraries for it. The config plugin raises the app to it.

### Known limitations

- **A trap leaks** all heap values that were alive in the call, and does not run `defer`
  ([docs/errors.md](docs/errors.md#what-a-trap-leaves-behind), [#950](https://github.com/anomalyco/blood/issues/950)).
- Calls are synchronous and block the JS thread ([docs/threading.md](docs/threading.md)).
- Android is arm64-v8a only. x86_64 emulators have to translate it. There is no simulator build for Intel Macs, and no support for iOS 16.
- Call times were measured on one real Android phone only (small calls about 1.2-1.7x hand-written C++, for noop and add the whole gap being the ~100 ns generated TypeScript wrapper; the 1 MiB hash 10% slower); both gaps are known and not optimised in 0.1.0. The translated emulator's 5x was most likely an artifact of the translation (cause not isolated). No iPhone was measured.
- The fields of a Blood error reach JS only as text.
- iOS libraries import the private symbols `__ulock_wait` and `__ulock_wake`, and so does the final Release simulator binary of the example app (checked with `nm -u`); not yet safe to assume that App Store review passes
  ([#2856](https://github.com/anomalyco/blood/issues/2856)). What App Review says to that is not known.
- Two Blood libraries in one program were tested on Linux, not in an app.
- A service can have about 160 operations.
- `blood check` and `blood test` report errors in the old generated code after a change of the service, until `blood-rn all` succeeds.

More, with workarounds: [docs/known-issues.md](docs/known-issues.md).

### Not in 0.1.0

- async operations and promises
- callbacks, events and streams
- web (wasm)
- an npm release: install the tarball that is attached to the GitHub release
- enums with payloads, tuples, maps, generic and recursive types
- Expo Go, and the old architecture of React Native
- the markdown example app
