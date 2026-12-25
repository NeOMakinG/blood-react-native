# blood-react-native

Call [Blood](https://github.com/anomalyco/blood) code from React Native as a normal native module.

> **Status (pre-alpha).** Works today on Android (emulator) and the iOS Simulator:
> a `blood-rn` **generator** ([packages/cli](packages/cli)) turns a Blood `@derive(rn.Module)` service
> into a typed Nitro module: numbers, booleans, strings, zero-copy `ArrayBuffer` in and out, typed
> errors (`BloodError`, `BloodTrap`), tested in [examples/hello-module](examples/hello-module) and the
> [example app](examples/app) self-test. **Planned (not built yet):** structs, enums, lists, Option,
> 64-bit ints, async/Promises, callbacks/events, packaging (xcframework/podspec/Gradle generation) and an
> Expo config plugin, a markdown example app, and web (wasm). Packaging files are still hand-written.
> See [docs/known-issues.md](docs/known-issues.md).

```
TS/JS -> JSI -> C++ glue (Nitro HybridObject) -> C ABI -> Blood (.a on iOS, .so on Android)
```

## Try it

Needs Node 22, Blood 0.0.22 (`curl -fsSL https://github.com/anomalyco/blood/raw/v0.0.22/tools/install/install.sh | sh -s -- --version 0.0.22`, then `~/.blood/bin` on `PATH`), and for apps Android NDK r27+ / JDK 17, or Xcode 26 + CocoaPods.

```sh
git clone https://github.com/NeOMakinG/blood-react-native && cd blood-react-native

# 1. the generator
(cd packages/cli && npm ci && npm run build)

# 2. look at the Blood module and generate the Nitro module from it
cat examples/hello-module/blood/main.blood           # a service annotated with @derive(rn.Module)
cd examples/hello-module
node ../../packages/cli/dist/cli.js extract           # runs `blood run`, writes interface.json
node ../../packages/cli/dist/cli.js generate          # exports.blood, specs, typed index.ts, C++ glue
npm ci && npm run specs                               # nitrogen

# 3. run it in an Expo development build
./build-blood.sh android      # or: ./build-blood.sh ios
cd ../app && npm ci
npx expo run:android --all-arch    # or: npx expo run:ios
```

The app shows a self-test of every supported type, the error cases and a trap. See
[examples/README.md](examples/README.md) for requirements and
[packages/cli/README.md](packages/cli/README.md) for the CLI.

## Early numbers (rough, hand-written milestone-1 bridge, one workload)

Measured with the hand-written bridge, before the generator.

On this one workload, Blood through this bridge **matched hand-written Nitro C++**, at about 3 ns
extra per call. Native code is of course far faster than JS on heavy byte work; that is true of any
native module and is not specific to Blood.

Release build, Hermes, iOS Simulator (Apple Silicon Mac host CPU, not a device), median of 9 runs
[min..max]. FNV-1a over a 1 MiB `ArrayBuffer`, no-op call overhead:

| | JS (`Math.imul`, `Uint8Array`) | hand-written Nitro C++ | Blood via this bridge |
|---|---|---|---|
| 1 MiB FNV-1a | 47.2 ms | 1.067 ms | 1.067 ms |
| no-op call | 10 ns | 68 ns [67..70] | 71 ns [71..72] |

The Blood call costs about 3 ns more than the C++ one (one extra C call and a trap check), and
a bridged call costs about 7x a JS no-op, so batch work into fewer calls. FNV-1a cannot be
vectorised, so this one test says little about compiler differences; broader workloads (SIMD,
allocation-heavy parsing vs Hermes' native `JSON.parse`), binary size and a safety demo are
planned: see [bench/PLAN.md](bench/PLAN.md). Android emulator numbers are in the receipts only
(translated arm64 on x86_64, not device numbers). JS source: [examples/app/bench.ts](examples/app/bench.ts).

Requirements: Blood 0.0.22, Expo SDK 57 (RN 0.86), Nitro 0.37.2, a development build (no Expo Go).
Blood only targets arm64 on Android.

License: MIT
