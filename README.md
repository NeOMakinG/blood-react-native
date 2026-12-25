# blood-react-native

Call [Blood](https://github.com/anomalyco/blood) code from React Native as a normal native module.

> **Status (v0.1.0, pre-alpha; Blood itself is pre-alpha too, with no backward compatibility).** Works today on the iOS Simulator and an Android emulator: a `blood-rn`
> **generator** ([packages/cli](packages/cli)) turns a Blood `@derive(rn.Module)` service into a typed
> Nitro module with its packaging (Gradle, CMake, podspec, Expo config plugin; [docs/packaging.md](docs/packaging.md)): numbers, 64-bit ints (`bigint`), booleans, strings, structs, enums, lists, `Option`,
> `ArrayBuffer` in and out, typed errors (`BloodError`, `BloodTrap`). Tested in
> [examples/hello-module](examples/hello-module) with an in-app self-test (run on the simulator, an emulator and one real Android phone) in the [example app](examples/app).
> **Planned (not built yet):** async/Promises, callbacks/events, a markdown example
> app, and web (wasm). `blood-rn` is not on npm yet. See [docs/known-issues.md](docs/known-issues.md).
>
> **App Store:** Blood's iOS libraries import the private Apple symbols `__ulock_wait` and `__ulock_wake`
> ([Blood #2856](https://github.com/anomalyco/blood/issues/2856)); the example app's final Release simulator binary does too (checked with `nm -u`).
> **It is not yet safe to assume that an app built on this passes App Store review.** Nothing has been submitted.
>
> **Platforms:** iOS (arm64) and **Android arm64 only** (Blood has no other Android target; x86_64 emulators run it
> through translation). The example app was tested on the iOS Simulator and an emulator, and its self-test and the call times were also
> run and measured on **one real Android phone (one model)**: small calls cost about 1.2-1.7x a hand-written C++ call there
> ([bench/RESULTS.md](bench/RESULTS.md)). **No iPhone was measured**, and nothing was tested on other Android devices.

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

Needs, on the machine that builds:

- Node **22.13 or newer** (React Native warns with older 22.x).
- Blood 0.0.22: `curl -fsSL https://github.com/anomalyco/blood/raw/v0.0.22/tools/install/install.sh | sh -s -- --version 0.0.22`, then `~/.blood/bin` on `PATH`.
  Blood compiles through **Clang 16 or newer** (on Debian/Ubuntu: `apt install clang lld`; Xcode provides it on macOS).
- Android: JDK 17 or newer, the Android SDK with NDK r27 (`ANDROID_HOME` set; `ANDROID_NDK_HOME` if the NDK is not under it). Blood only builds arm64 on Android.
- iOS (macOS only): Xcode 26 and CocoaPods.

Install the generator from the release tarball (it is not on npm; the checksum is in the
[release notes](https://github.com/NeOMakinG/blood-react-native/releases/tag/v0.1.0)):

```sh
npm install -g https://github.com/NeOMakinG/blood-react-native/releases/download/v0.1.0/blood-rn-0.1.0.tgz
```

To work on the generator or run the example app from source instead:

```sh
git clone https://github.com/NeOMakinG/blood-react-native && cd blood-react-native
(cd packages/cli && npm ci && npm run build && npm link)    # puts `blood-rn` on PATH
```

**Your own module**, from nothing to an app. Work in a new empty directory outside any clone of this repository; the module and the app are siblings in it:

```sh
mkdir work && cd work
blood-rn init my-sensor             # a sample service, and everything around it; builds Android, and iOS on macOS
                                    # (on a Mac without the Android NDK: --platform ios)
npx create-expo-app@latest my-app --template blank-typescript@sdk-57   # or use your existing Expo SDK 57 app
cd my-app
echo "install-links=true" >> .npmrc # npm copies local modules, instead of linking them
npm install --save-exact react-native-nitro-modules@0.37.2
npm install --install-links ../my-sensor     # then add "plugins": ["my-sensor"] to the "expo" object in app.json
npx expo prebuild --no-clean        # only if the app already has android/ or ios/: applies the plugin
                                    # (plain `expo prebuild` clears those folders and deletes your own native edits)
npx expo run:android --all-arch     # or: npx expo run:ios
```

If `app.json` sets no application id, Expo picks one. **If more than one Android device is attached, Expo SDK 57 runs `adb reverse` on every authorized one
of them, whatever device you select** (read from its source, not observed): detach the others, or use an emulator on a machine with no
other devices, before you run it.

Edit `../my-sensor/blood/main.blood`, then build it and install the new copy (until `blood-rn all` succeeds, `blood check` and
`blood test` complain about the old generated code, for example "no method `rn_add`": run `blood-rn all` first). `npm install` alone says "up to date" and keeps
the old one:

```sh
(cd ../my-sensor && blood-rn all)   # on a Mac without the Android NDK: blood-rn all --platform ios
npm uninstall my-sensor && npm install --install-links ../my-sensor
npx expo run:android --all-arch     # rebuild the app (or: npx expo run:ios)
```

`main.blood` and `blood-rn.json` are the only files you write; [docs/packaging.md](docs/packaging.md) explains the others.
Function names that are keywords in C++ or JavaScript (`double`, `delete`, ...) are refused with a message; rename them in Blood.
Blood's own help: `blood guide std`.

**Types.** Scalars, `bool`, `str` and `[u8]` bytes work as they are. `Vec<T>` and `Option<T>` work over those types. Your own `struct` and fieldless `enum` need
`@derive(bind.Pack)` on the type (comparing enum values with `==` in Blood also needs `Eq`); see [docs/type-mapping.md](docs/type-mapping.md):

```blood
@derive(bind.Pack, Eq)
pub enum Tier { Low, High }

@derive(bind.Pack)
pub struct Item { id: u32, name: str, score: f64 }

@derive(rn.Module)
pub service Items {
    fn top(items: Vec<Item>, n: u32) -> Vec<str>      // JS: top([{ id: 1, name: 'a', score: 2.5 }], 3): string[]
    fn tier(score: f64) -> Option<Tier>               // JS: 'Low' | 'High' | undefined
    fn xor_bytes(data: [u8], key: u8) -> Vec<u8>      // JS: xorBytes(data: ArrayBuffer, key: number): ArrayBuffer   (pass `view.buffer` for a typed array)
}
```

**Use it from TypeScript** (names come from your service; this is the shape for the sample):

```ts
// for example in App.tsx of the app
import { mySensor, BloodError, BloodTrap } from 'my-sensor'

try {
  console.log(mySensor.greet('World'))          // 'Hello, World!'  (typed: strings, numbers, ArrayBuffer, structs, lists, bigint)
  console.log(mySensor.divide(10, 0))           // throws a BloodError of type 'DivByZero'
} catch (e) {
  if (e instanceof BloodError) console.log(e.type, e.message)   // BloodError DivByZero: the `fails { DivByZero }` of `divide`
  else if (e instanceof BloodTrap) console.log('trap', e.code)  // a bug in the Blood code (see "What a Blood trap does")
  else throw e
}
```

A Blood error's fields reach JS only as text in `e.message`.

**The example app**, which runs a self-test of the main types, the errors and a trap in the app. Every supported type is tested on the
computer instead, against the real Blood library ([native.test.ts](packages/cli/test/native.test.ts)):

```sh
cd examples/hello-module && npm ci && blood-rn all    # --platform android or ios for only one
cd ../app && npm ci
npx expo run:android --all-arch     # or: npx expo run:ios
```

See [examples/README.md](examples/README.md) for requirements and
[packages/cli/README.md](packages/cli/README.md) for the CLI.

## Documentation

- [Architecture](docs/architecture.md): from a Blood service to a call in the app, and which files are generated
- [Type mapping](docs/type-mapping.md): Blood, C and TypeScript types, ranges, copies, refused types
- [Errors](docs/errors.md): `BloodError`, `BloodTrap`, wrong arguments, what a trap leaves behind
- [Threading](docs/threading.md): what runs where, and what is not supported yet
- [Packaging](docs/packaging.md): the files of a module, and how an app installs it
- [CLI](packages/cli/README.md): commands and `blood-rn.json`
- [Interface JSON and C ABI](docs/interface-schema.md)
- [Pinned versions](docs/pinned-versions.md) and [known issues](docs/known-issues.md)
- [Why Nitro (ADR 0001)](docs/adr/0001-nitro-over-turbomodule.md)
- [Contributing](CONTRIBUTING.md) and [changelog](CHANGELOG.md)

## Numbers

**One real Android phone (a Seeker, Android 16, arm64; one model, so not typical), release build, Hermes**, medians of 9 rounds in
two separate launches (the rows shown differ between them by about 1%). Full tables, method, the iOS Simulator numbers, the comparison with
hand-written Nitro C++ and with craby (Rust), lines of code, safety and size: [bench/RESULTS.md](bench/RESULTS.md).

| per call | JS | hand-written Nitro C++ | Blood via this bridge | Blood / C++ |
|---|---|---|---|---|
| noop | 23 ns | 269 ns | 345 ns | 1.3x |
| greet("World") | 161 ns | 386 ns | 663 ns | 1.7x |
| reverse 64 B | 2.19 us | 1.87 us | 2.29 us | 1.2x |
| fnv1a over 1 MiB | 132 ms | 1.26 ms | 1.39 ms | **1.10x (Blood is 10% slower)** |

Small calls cost about 1.2-1.7x a hand-written C++ call, the 1 MiB hash is 10% slower than C++, and **plain JS is faster than a native call for
tiny work** (noop, add, greet: 23-161 ns against 270-660 ns), so batch work; native code wins by about 60-105x on 1 MiB buffers. About 100 ns of a small
Blood call is the generated TypeScript wrapper (typed errors, argument handling), and the hash gap is probably code generation (not investigated): both are known and
not optimised in 0.1.0 ([docs/known-issues.md](docs/known-issues.md)). On the iOS Simulator (a Mac's CPU, **not a device**) the gaps are
smaller; no iPhone was measured.

The case for this bridge is generated typed marshaling of Blood services, not speed or safety versus Rust. **craby (Rust) still has the more
mature scaffolding and ecosystem**: it is on npm, also creates an example app, and builds all four Android ABIs and the Intel simulator.
Since milestone M5 `blood-rn` generates the packaging too: the example module keeps 11 lines of it, down from 359, where the craby module keeps
172 from its scaffold ([bench/loc/RESULTS.md](bench/loc/RESULTS.md)). The whole comparison is in [bench/RESULTS.md](bench/RESULTS.md).

Requirements: Blood 0.0.22, Expo SDK 57 (RN 0.86), Nitro 0.37.2, a development build (no Expo Go).
Blood only targets arm64 on Android.

License: MIT
