# Hand-written M1 example

`hello-module` is a Nitro module whose C++ `HybridHello` calls a Blood `@export` function.
`app` is an Expo dev-build app that shows the result. This is the hand-written precursor of
what the generator will emit.

Prerequisites: Blood 0.0.22 (`blood --version`), Node 22, and per platform:
Android NDK (`ANDROID_NDK_HOME`, r27+, JDK 17+) or Xcode 26 with CocoaPods.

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
- Expo SDK 57 / React Native 0.86 / Nitro 0.37.2. Expo SDK 58 compiles `ExpoModulesJSI` from source and needs Xcode 26.4+; with Xcode 26.3 it fails, so this repo pins SDK 57.
- Blood only targets arm64 on Android (no x86_64): use an arm64 device, or an x86_64 Google-APIs emulator, which runs the arm64 app through translation (slow, not representative of device speed).

See `docs/known-issues.md`.

Host tests (C++ glue against the real Blood library): `hello-module/tests/run.sh`; Blood unit tests: `cd hello-module/blood && blood test`.
iOS simulator builds are arm64 only (Apple Silicon Mac).
