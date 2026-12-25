# Known Blood issues and workarounds

Pinned: Blood 0.0.22. Upstream issues are linked; we do not file issues or PRs upstream.

| Area | Problem | Workaround here | Upstream |
|---|---|---|---|
| Android ABI | Blood only targets `android-arm64`; no x86_64/armv7 | Build arm64 only; run `expo run:android --all-arch` on x86_64 emulators (`buildArchs: ["arm64-v8a"]`). x86_64 Google-APIs emulators run it through arm64 translation, which needs `useLegacyPackaging: true` so SoLoader finds the extracted libs. | [docs/targets.md](https://github.com/anomalyco/blood/blob/v0.0.22/docs/targets.md) |
| Android | No `staticlib` on Android, so the Blood code ships as a separate `libbhello.so` | CMake links it as an imported shared library | [#689](https://github.com/anomalyco/blood/issues/689) |
| iOS | Static libs import private `__ulock_wait`/`__ulock_wake` | none; fine on simulator, may matter for App Store review | [#2856](https://github.com/anomalyco/blood/issues/2856) |
| FFI deps | Projects depending on `pkg/jni` or `pkg/objc` are refused | do not use them; the bridge is plain C ABI | [#417](https://github.com/anomalyco/blood/issues/417) |
| cdylib | crash on `dlclose` | never `dlclose` the Blood library | [#2472](https://github.com/anomalyco/blood/issues/2472) |
| traps | Export trap state / leaks | the generated C++ checks `<rtPrefix>_last_trap_code()` right after every call on the same thread | [#3565](https://github.com/anomalyco/blood/issues/3565), [#950](https://github.com/anomalyco/blood/issues/950) |
| several libraries, static | Two `staticlib`s built without `--rt-prefix` do not link: every runtime, std and `rn` symbol is global in both (486 `multiple definition of ...` errors for the two small modules in tests/two-libs) | build each with its own `--rt-prefix NAME`; then only its exports and `NAME_*` runtime functions are global. Verified for linux-x64, not yet for iOS | `blood build --rt-prefix` |
| several libraries, shared | Two `cdylib`s without `--rt-prefix` link silently (seen on linux-x64), but both export `blood_last_trap_code`: the first one linked answers for both, so the second one's traps read as 0 and its zero results pass as valid | same | `blood build --rt-prefix` |
| deriver size | A service with too many operations is refused with `plan wired visit limit` (about 160 small ones) | split the service | compiler `eval/plan/nodes.blood` |
| packed values | Blood documents `bind.Pack` as unversioned, so an upgrade may change the bytes of structs, enums, lists and options | Blood is pinned; `blood/rn/packed_tests.blood` and hello's `ctest` compare exact bytes and fail if they change. Then update docs/interface-schema.md and the generator together | `std/bind/pack.blood` |
| deriver, missing `bind.Pack` | The deriver cannot see whether a type derives `bind.Pack`, so a missing one is reported against the derived `rn_<op>`, at the `@derive(rn.Module)` line. The message names the type; it suggests the derive only when the type is used directly, not inside a list | add `@derive(bind.Pack)` to the named type | compiler, `[check] trait_impl` |
| deriver | `@derive` cannot attach `@export` to emitted fns | the deriver emits `rn_interface()` (the interface JSON) and one `rn_<op>` function per operation; the CLI generates the thin `@export` wrappers that call them | compiler `eval/plan.blood` |
| stored results | There is no `rn_drop`: a stored result (larger than the first buffer, 256 bytes in the generated C++) can only be dropped by reading it. If the glue fails before that, for example without memory for the buffer, the result stays stored until that thread's next buffered call or exit | none; at most one result per thread is kept | ours, not Blood: `blood/rn/stash.blood` |
| Expo | Expo SDK 58 builds `ExpoModulesJSI` from source and requires Swift from Xcode 26.4+ | examples pin Expo SDK 57 (RN 0.86.3); revisit when Xcode 26.4+ is available | Expo, not Blood |
