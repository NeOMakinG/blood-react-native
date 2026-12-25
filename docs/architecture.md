# Architecture

`blood-rn` turns a Blood service into a React Native module. The author writes the service and one configuration
file. Everything between the service and the TypeScript caller is generated or built.

## The pipeline

```
 blood/main.blood                          blood-rn.json
 @derive(rn.Module) service                names, paths, versions
        |                                         |
        |  blood-rn extract                       |
        v  (runs the package on your computer)    |
 interface.json                                   |
        |                                         |
        +--------------------+--------------------+
                             |  blood-rn generate
        +--------------------+--------------------+--------------------+
        v                    v                    v                    v
 blood/exports.blood   cpp/                 src/                 packaging
 the C functions       Hybrid<M>.hpp, .cpp  specs/<M>.nitro.ts   package.json, podspec,
        |              BloodBridge.hpp      index.ts, codec.ts   Gradle, CMake, plugin
        |                    |                    |                    |
        |  blood-rn build    |                    |  nitrogen, tsc     |
        v                    |                    v                    |
 lib<prefix>.so (Android)    |              nitrogen/, lib/            |
 xcframework (iOS)           |                    |                    |
 cpp/<prefix>.h              |                    |                    |
        |                    |                    |                    |
        +--------------------+---------+----------+--------------------+
                                       |  expo prebuild, then Gradle or Xcode
                                       v
                                    the app
```

`blood-rn all` runs every step up to the built libraries. [packaging.md](packaging.md#what-all-does) lists the steps, their
requirements and what each one writes.

1. **Derive.** `@derive(rn.Module)` runs inside the Blood compiler ([blood/rn/module.blood](../blood/rn/module.blood)). It
   checks that every type can cross to JS, and adds to the service `rn_interface()`, which returns the interface JSON, and one
   `rn_<operation>` function per operation, which converts arguments and results.
2. **Extract.** The CLI runs the Blood package with `--rn-interface`, checks the JSON and saves it as `interface.json`. The format
   is in [interface-schema.md](interface-schema.md).
3. **Generate.** The CLI writes the binding and the packaging from `interface.json` and `blood-rn.json`. This step needs no
   Blood. A deriver cannot attach `@export`, so the CLI also writes the C functions, `exports.blood`.
4. **Nitrogen.** Nitro's generator reads the spec `<Module>.nitro.ts` and writes the JSI bindings and the autolinking files.
   `tsc` compiles the wrapper to `lib/`.
5. **Build.** `blood build` compiles the package for each target, with `--rt-prefix` and `--emit-header`:

   | Platform | Blood target | Kind | Result |
   |---|---|---|---|
   | Android | `android-arm64` | `cdylib` | `lib<prefix>.so` in `jniLibs/arm64-v8a` |
   | iOS | `ios-arm64`, `ios-sim-arm64` | `staticlib` | one xcframework |
   | host | your computer | `cdylib` | only the C header is kept |

   `--rt-prefix` renames the symbols of the Blood runtime, so that several Blood libraries fit in one app
   ([interface-schema.md](interface-schema.md#several-blood-libraries-in-one-app)).
6. **App.** The app installs the module as an npm package. Autolinking finds it, and its config plugin sets the ABI and the
   lowest OS versions ([packaging.md](packaging.md#how-the-app-finds-the-module)).

## Generated files

You write `blood/main.blood` and `blood-rn.json`. The rest of a module comes from a tool:

| Files | From |
|---|---|
| `interface.json` | `blood-rn extract` |
| `blood/exports.blood` | `blood-rn generate` |
| `cpp/Hybrid<Module>.hpp`, `.cpp`, `cpp/BloodBridge.hpp` | `blood-rn generate` |
| `src/specs/<Module>.nitro.ts`, `src/index.ts`, and `src/codec.ts` if a type needs it | `blood-rn generate` |
| `package.json`, `nitro.json`, `tsconfig.json`, `.gitignore`, podspec, `android/`, `ios/Bridge.h`, `app.plugin.js`, `react-native.config.js` | `blood-rn generate` |
| `blood/package.blood`, `blood/workspace.blood`, `blood/.blood-rn/` | `blood-rn sync` |
| `nitrogen/` | nitrogen |
| `lib/` | `tsc` |
| `cpp/<prefix>.h`, `jniLibs/`, the xcframework | `blood-rn build` |

[packaging.md](packaging.md#layout-of-a-module) says which of them to commit, and
[how to take over a generated file](packaging.md#changing-a-generated-file).

## What happens in a call

At runtime there is no Node, no CLI, no interface JSON and no deriver. The app has the wrapper in its JS bundle, and the compiled C++ and Blood:

```
 mySensor.greet('World')           src/index.ts          encodes packed arguments, turns errors into typed ones
   -> HybridMySensorSpec           nitrogen/             JSI values <-> C++ values
     -> HybridMySensor::greet      cpp/                  checks ranges, calls C, checks for a trap, fetches the result
       -> bmysensor_greet          blood/exports.blood   C ABI; provides the layer
         -> MySensor.rn_greet      @derive(rn.Module)    decodes arguments, encodes the result or the error
           -> MySensor.Live.greet  blood/main.blood      your code
```

The whole path is synchronous, on the thread of the caller ([threading.md](threading.md)). `exports.blood` provides the layer again on
every call, so state that the layer builds does not outlive a call.

Lists, options, structs and enums cross as one `ArrayBuffer` per value, in the encoding of Blood's `bind.Pack`. The TypeScript
wrapper writes and reads it, so Nitro and the C++ only see bytes. Everything else crosses as a scalar or as pointer and length
([type-mapping.md](type-mapping.md)).

### Results and failures over the C ABI

A **direct** function returns a scalar or nothing, has no `fails` and takes no packed value. It has the C signature you expect.

Every other function is **buffered**: it takes `(uint8_t *out, size_t cap)` at the end and returns a `uint64_t`.

- A size up to `cap`: the result is in `out`.
- A size above `cap`: the result waits in the **stash**, and `<prefix>_rn_read` fetches it. The operation does not run again. The
  generated C++ starts with a buffer of 256 bytes.
- `UINT64_MAX`: the call failed, and `<prefix>_rn_error` has the message.

The stash is one slot per thread and library ([blood/rn/rn_stash.c](../blood/rn/rn_stash.c)). After every call the C++ first asks
`<rtPrefix>_last_trap_code()`, because a call that trapped returns 0, which can also be a valid result. The full protocol is in
[interface-schema.md](interface-schema.md#direct-and-buffered-functions), the errors that JS sees in [errors.md](errors.md).

## Why Nitro

Nitro provides typed C++ hybrid objects with `ArrayBuffer` support, and nitrogen generates the JSI layer and the registration on
both platforms. A C++ TurboModule would need more hand-written code for the same. The cost is a pinned third-party dependency.
The decision and its risks are in [ADR 0001](adr/0001-nitro-over-turbomodule.md). The C ABI and the interface JSON do not
depend on Nitro.

## Where the code is

| Directory | Content |
|---|---|
| [blood/rn](../blood/rn) | the Blood package `rn`: the deriver, the stash, their tests |
| [packages/cli](../packages/cli) | `blood-rn`; one file per kind of output in `src/emit` |
| [examples/hello-module](../examples/hello-module) | a generated module that uses every supported kind of type, with tests of its C ABI and C++ |
| [examples/app](../examples/app) | an Expo app with a self-test and the benchmark |
| [tests/two-libs](../tests/two-libs) | two Blood libraries in one program |
| [bench](../bench) | measurements and what they compare with |
