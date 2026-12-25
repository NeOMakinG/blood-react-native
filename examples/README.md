# Example

`hello-module` is a Nitro module for the Blood service in `hello-module/blood`. The
[`blood-rn` CLI](../packages/cli) generates its binding and its packaging from `blood-rn.json`
([docs/packaging.md](../docs/packaging.md)). Only `Bench` in `hello-module/bench`, the C++ baseline of the benchmark, is
written by hand. `app` is an Expo dev-build app that shows the result.

Prerequisites: Blood 0.0.22 (`blood --version`; on Linux it needs clang 16+), Node 22.13+, and per platform:
Android NDK r27+ (in `ANDROID_HOME`, or set `ANDROID_NDK_HOME`) and JDK 17+, or Xcode 26 with CocoaPods.

```sh
# run from the examples/ directory
cd hello-module && npm ci && npm run specs     # nitrogen -> nitrogen/generated
./build-blood.sh android                         # or: ./build-blood.sh ios
cd ../app && npm ci
npx expo run:android --all-arch   # --all-arch is required on x86_64 emulators, otherwise Expo
                                  # passes the emulator ABI and overrides the arm64-only setting
npx expo run:ios
```

Requirements and limits:
- Expo SDK 57 / React Native 0.86 / Nitro 0.37.2. Expo SDK 58 compiles `ExpoModulesJSI` from source and needs Xcode 26.4+ (SDK 57 also compiles it, with Xcode 26.x); with Xcode 26.3 SDK 58 fails, so this repo pins SDK 57.
- Blood only targets arm64 on Android (no x86_64): use an arm64 device, or an x86_64 Google-APIs emulator, which runs the arm64 app through translation (slow, not representative of device speed).

See `docs/known-issues.md`.

After a change of the Blood service (first `npm ci && npm run build` in `packages/cli`):

```sh
cd hello-module
node ../../packages/cli/dist/cli.js all     # or: --platform android, ios or host
```

`app` has the module as a link, so it needs no new install, only a new build. An app outside of this repository should have a
copy: see [docs/packaging.md](../docs/packaging.md#installing-a-module-into-an-app).

Host tests (C++ glue against the real Blood library): `hello-module/tests/run.sh`; Blood unit tests: `hello-module/build-blood.sh sync && cd hello-module/blood && blood test` (`sync` writes the generated `blood/.blood-rn/` runtime that Blood needs to find).
iOS simulator builds are arm64 only (Apple Silicon Mac).
