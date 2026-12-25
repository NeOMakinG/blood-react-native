# Hand-written lines

Written by `bench/loc/count.sh`. Do not edit; run it again.

| module | functions | module | packaging | total | who writes the packaging |
|---|---|---|---|---|---|
| Blood at `73a26a5` | 7 | 50 (2 files) | 359 (16 files) | 409 (18 files) | by hand, no scaffold until M5 |
| Blood, working tree | 13 | 79 (2 files) | 359 (16 files) | 438 (18 files) | by hand, no scaffold until M5 |
| C++ (Nitro) | 7 | 85 (5 files) | 316 (13 files) | 401 (18 files) | `nitrogen init` writes a similar set |
| Rust (craby) | 7 | 66 (4 files) | 172 (9 files) | 238 (13 files) | `crabygen init` writes it |

- **Module**: the functions, the interface and the generator's config. **Packaging**: what npm, Gradle, CMake, CocoaPods
  and the compiler need.
- Compare the rows with 7 functions. The working tree of the Blood module has more functions and also structs, enums and lists.
- Blood has the smallest module part when it is counted without packaging. Its packaging is the worst of the three,
  because the author must write all of it. `nitrogen init` and `crabygen init` write theirs.
- The C++ module checks each number's range itself. The Rust module does too. For Blood the generated C++ does it.
- Not in the total: the Blood module carries a copy of the bridge's Blood library (545 lines, 4 files), because Blood
  0.0.22 takes no path dependency outside the workspace. The author copies it but does not write it.
- Not counted: blank lines, comments, tests, lockfiles, dotfiles, README and LICENSE, lint and format config, the overhead
  benchmark in hello-module (`Bench`), and files that a generator writes again on each run. Those are `exports.blood`,
  `cpp/`, `src/`, `nitro.json` and `bhello.h` for Blood, `nitrogen/` for Blood and C++, and for craby the files
  that `crabygen` recreates or marks "Auto generated", plus `android/stubs/` and `CrabySignals.h`.
- Line counts depend on formatting. `main.blood` has many one-line functions; the C++ and the Rust spread theirs over more lines.

## Files

### Blood at `73a26a5`: module

| file | lines |
|---|---|
| `blood/main.blood` | 41 |
| `blood-rn.json` | 9 |
| **2 files** | **50** |

### Blood at `73a26a5`: packaging

| file | lines |
|---|---|
| `blood/package.blood` | 6 |
| `blood/workspace.blood` | 1 |
| `build-blood.sh` | 21 |
| `package.json` | 55 |
| `tsconfig.json` | 29 |
| `babel.config.js` | 3 |
| `react-native.config.js` | 8 |
| `BloodHello.podspec` | 25 |
| `ios/Bridge.h` | 1 |
| `android/build.gradle` | 113 |
| `android/gradle.properties` | 5 |
| `android/fix-prefab.gradle` | 40 |
| `android/CMakeLists.txt` | 28 |
| `android/src/main/AndroidManifest.xml` | 2 |
| `android/src/main/cpp/cpp-adapter.cpp` | 8 |
| `android/src/main/java/com/margelo/nitro/bloodhello/BloodHelloPackage.kt` | 14 |
| **16 files** | **359** |

### Blood, working tree: module

| file | lines |
|---|---|
| `blood/main.blood` | 70 |
| `blood-rn.json` | 9 |
| **2 files** | **79** |

### Blood, working tree: packaging

| file | lines |
|---|---|
| `blood/package.blood` | 6 |
| `blood/workspace.blood` | 1 |
| `build-blood.sh` | 21 |
| `package.json` | 55 |
| `tsconfig.json` | 29 |
| `babel.config.js` | 3 |
| `react-native.config.js` | 8 |
| `BloodHello.podspec` | 25 |
| `ios/Bridge.h` | 1 |
| `android/build.gradle` | 113 |
| `android/gradle.properties` | 5 |
| `android/fix-prefab.gradle` | 40 |
| `android/CMakeLists.txt` | 28 |
| `android/src/main/AndroidManifest.xml` | 2 |
| `android/src/main/cpp/cpp-adapter.cpp` | 8 |
| `android/src/main/java/com/margelo/nitro/bloodhello/BloodHelloPackage.kt` | 14 |
| **16 files** | **359** |

### C++ (Nitro): module

| file | lines |
|---|---|
| `cpp/HybridCppHello.hpp` | 15 |
| `cpp/HybridCppHello.cpp` | 49 |
| `src/specs/CppHello.nitro.ts` | 10 |
| `src/index.ts` | 3 |
| `nitro.json` | 8 |
| **5 files** | **85** |

### C++ (Nitro): packaging

| file | lines |
|---|---|
| `package.json` | 53 |
| `tsconfig.json` | 29 |
| `babel.config.js` | 3 |
| `react-native.config.js` | 8 |
| `CppHello.podspec` | 22 |
| `ios/Bridge.h` | 1 |
| `android/build.gradle` | 113 |
| `android/gradle.properties` | 5 |
| `android/fix-prefab.gradle` | 40 |
| `android/CMakeLists.txt` | 20 |
| `android/src/main/AndroidManifest.xml` | 2 |
| `android/src/main/cpp/cpp-adapter.cpp` | 6 |
| `android/src/main/java/com/margelo/nitro/cpphello/CppHelloPackage.kt` | 14 |
| **13 files** | **316** |

### Rust (craby): module

| file | lines |
|---|---|
| `crates/lib/src/craby_hello_impl.rs` | 47 |
| `src/NativeCrabyHello.ts` | 12 |
| `src/index.ts` | 1 |
| `craby.toml` | 6 |
| **4 files** | **66** |

### Rust (craby): packaging

| file | lines |
|---|---|
| `package.json` | 80 |
| `tsconfig.json` | 16 |
| `tsdown.config.ts` | 8 |
| `react-native.config.js` | 16 |
| `CrabyHello.podspec` | 22 |
| `Cargo.toml` | 12 |
| `rust-toolchain.toml` | 2 |
| `crates/lib/Cargo.toml` | 13 |
| `crates/lib/build.rs` | 3 |
| **9 files** | **172** |

### Copied: the bridge's Blood library

| file | lines |
|---|---|
| `blood/rn/package.blood` | 12 |
| `blood/rn/module.blood` | 395 |
| `blood/rn/stash.blood` | 75 |
| `blood/rn/rn_stash.c` | 63 |
| **4 files** | **545** |
