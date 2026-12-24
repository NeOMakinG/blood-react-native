# blood-react-native

Call [Blood](https://github.com/anomalyco/blood) code from React Native as a normal native module.

> **Status (pre-alpha, 2026-12-24).** Works today: one **hand-written** example
> ([`examples/hello-module`](examples/hello-module)) where Blood functions run on Android and the
> iOS Simulator through Nitro: numbers, and zero-copy `ArrayBuffer` in; Blood traps become JS errors.
> **Planned (not built yet):** the generator CLI (strings, structs, enums, lists, Option, errors),
> async/Promises, callbacks/events, packaging (xcframework/podspec/Gradle) and Expo config plugin,
> a markdown example app, and web (wasm). See [docs/known-issues.md](docs/known-issues.md).

```
TS/JS -> JSI -> C++ glue (Nitro HybridObject) -> C ABI -> Blood (.a on iOS, .so on Android)
```

## Early numbers (rough, milestone 1, one workload)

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
