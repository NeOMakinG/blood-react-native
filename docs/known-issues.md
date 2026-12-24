# Known Blood issues and workarounds

Pinned: Blood 0.0.22. Upstream issues are linked; we do not file issues or PRs upstream.

| Area | Problem | Workaround here | Upstream |
|---|---|---|---|
| Android ABI | Blood only targets `android-arm64`; no x86_64/armv7 | Build arm64 only; run `expo run:android --all-arch` on x86_64 emulators (`buildArchs: ["arm64-v8a"]`). x86_64 Google-APIs emulators run it through arm64 translation, which needs `useLegacyPackaging: true` so SoLoader finds the extracted libs. | [docs/targets.md](https://github.com/anomalyco/blood/blob/v0.0.22/docs/targets.md) |
| Android | No `staticlib` on Android, so the Blood code ships as a separate `libbhello.so` | CMake links it as an imported shared library | [#689](https://github.com/anomalyco/blood/issues/689) |
| iOS | Static libs import private `__ulock_wait`/`__ulock_wake` | none; fine on simulator, may matter for App Store review | [#2856](https://github.com/anomalyco/blood/issues/2856) |
| FFI deps | Projects depending on `pkg/jni` or `pkg/objc` are refused | do not use them; the bridge is plain C ABI | [#417](https://github.com/anomalyco/blood/issues/417) |
| cdylib | crash on `dlclose` | never `dlclose` the Blood library | [#2472](https://github.com/anomalyco/blood/issues/2472) |
| traps | Export trap state / leaks | check `blood_last_trap_code()` right after every call on the same thread | [#3565](https://github.com/anomalyco/blood/issues/3565), [#950](https://github.com/anomalyco/blood/issues/950) |
| deriver | `@derive` cannot attach `@export` to emitted fns | deriver emits `rn_interface()` JSON + `*_json` fns; the CLI generates the thin `@export` wrappers | compiler `eval/plan.blood` |
| Expo | Expo SDK 58 builds `ExpoModulesJSI` from source and requires Swift from Xcode 26.4+ | examples pin Expo SDK 57 (RN 0.86.3); revisit when Xcode 26.4+ is available | Expo, not Blood |
