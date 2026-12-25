# blood-react-native

Call [Blood](https://github.com/anomalyco/blood) code from React Native as a normal native module.

> **Status (pre-alpha).** Works today on the iOS Simulator and an Android emulator: a `blood-rn`
> **generator** ([packages/cli](packages/cli)) turns a Blood `@derive(rn.Module)` service into a typed
> Nitro module: numbers, 64-bit ints (`bigint`), booleans, strings, structs, enums, lists, `Option`,
> `ArrayBuffer` in and out, typed errors (`BloodError`, `BloodTrap`). Tested in
> [examples/hello-module](examples/hello-module) with an in-app self-test (run on the simulator and emulator) in the [example app](examples/app).
> **Planned (not built yet):** generated packaging (xcframework/podspec/Gradle/CMake) and an Expo config
> plugin (the packaging files are still hand-written), async/Promises, callbacks/events, a markdown example
> app, and web (wasm). See [docs/known-issues.md](docs/known-issues.md).

```
TS/JS -> JSI -> C++ glue (Nitro HybridObject) -> C ABI -> Blood (.a on iOS, .so on Android)
```

## What a Blood trap does (read this before relying on it)

A Blood trap (integer overflow, out-of-bounds index, failed assertion) does not crash the app: the
generated bridge turns it into a catchable JS `BloodTrap` error, and later calls work. It is **not** an
exception with cleanup, though. After a trap (measured in [bench/traps](bench/traps/README.md)):

- memory that was live in the trapped call is **leaked** (about 104 MB per 100,000 traps holding a 1 KiB list; upstream issue #950);
- `defer` blocks do not run, and half-done changes are not undone;
- a lock held at the time is poisoned for good (threads waiting on it trap instead of hanging);

So treat traps as bugs, not control flow: keep services stateless, and report expected failures with
typed `fails { ... }` errors, which become `BloodError` and leak nothing.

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

## Numbers

Measured on the iOS Simulator (Apple Silicon host CPU, **not a device**), release build, Hermes. Full tables, method,
the comparison with hand-written Nitro C++ and with craby (Rust), lines of code, safety and size:
[bench/RESULTS.md](bench/RESULTS.md).

| per call | JS | hand-written Nitro C++ | Blood via this bridge |
|---|---|---|---|
| noop | 11 ns | 73 ns | 91 ns |
| greet("World") | 58 ns | 126 ns | 196 ns |
| fnv1a over 1 MiB | 45.4 ms | 1.001 ms | 1.002 ms |
| reverse 1 MiB | 14.8 ms | 0.316 ms | 0.189 ms |

Heavy byte work matches hand-written C++ (native code beats JS there; `reverse` is faster than the `-Os`-built C++ baseline,
not necessarily than optimized C++); tiny calls cost about 20-100 ns more than
C++ and are slower than plain JS, so batch work. The case for this bridge is generated typed marshaling of Blood
services, not speed or safety versus Rust. Android call latency on the (translated) emulator is unexplained and unverified.

Requirements: Blood 0.0.22, Expo SDK 57 (RN 0.86), Nitro 0.37.2, a development build (no Expo Go).
Blood only targets arm64 on Android.

License: MIT
