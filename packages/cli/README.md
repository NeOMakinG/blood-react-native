# blood-rn

Turns a Blood service that has `@derive(rn.Module)` into a React Native module that an Expo app can install.

The author writes the service and `blood-rn.json`. The CLI writes the binding (Blood exports, C++ class, Nitro spec,
TypeScript wrapper) and the packaging (`package.json`, Gradle, CMake, podspec, Expo config plugin), and builds the Blood
library. [examples/hello-module](https://github.com/NeOMakinG/blood-react-native/blob/main/examples/hello-module) is its output, and
[docs/packaging.md](https://github.com/NeOMakinG/blood-react-native/blob/main/docs/packaging.md) explains what each file is for and how an app installs the module.

```sh
# install it once (blood-rn is not on npm; the tarball is attached to each GitHub release):
npm install -g https://github.com/NeOMakinG/blood-react-native/releases/download/v0.1.0/blood-rn-0.1.0.tgz
# or, from a clone of the repository: cd packages/cli && npm ci && npm run build && npm link
# on Linux, Blood also needs clang 16 or newer: sudo apt install clang lld

blood-rn init my-sensor     # a new module with a sample service, ready to install
cd my-sensor
blood-rn all                # after each change of blood/main.blood
```

| Command | What it does |
|---|---|
| `init [dir]` | writes a sample service and its configuration, runs `npm install`, then does the same as `all`. The directory must be empty, except for `.git`, README and LICENSE; its name becomes the name of the module. With `--no-install` it stops after `generate`. If it fails, the same command continues |
| `all` | `extract`, `generate`, nitrogen, TypeScript, `build` |
| `sync` | writes what Blood needs next to `main.blood`: `package.blood`, `workspace.blood`, and the bridge's Blood library in `.blood-rn/`, which git ignores. The other commands do this too. In a fresh clone, run it before `blood test` or the language server |
| `extract` | runs `blood run . -- --rn-interface` in `bloodDir` and writes `interface.json`. It replaces no file that is not interface JSON |
| `generate` | writes the binding and the packaging; `--check` only compares, and exits with 1 on a difference. A missing `.blood-rn/` is not one |
| `build` | builds the Blood library and its C header |

`--platform` of `init`, `all` and `build` is `android`, `ios` (macOS only), `host` (only shows that the package compiles, and
updates the header), `none` or `all` (the default: Android, and iOS on macOS; use `init --platform ios` on a Mac without the Android NDK). The NDK, r27 or
newer, comes from `ANDROID_NDK_HOME`, or else from `ANDROID_HOME`.

`init`, `all`, `extract` and `build --platform host` compile for your computer. On Linux they stop at once if there is no clang 16 or
newer on `PATH` (as `clang-<version>` or `clang`) and `BLOOD_CC` is not set.

`main` of the Blood package must print `<Service>.rn_interface()` when it gets `--rn-interface`. The JSON is described in
[docs/interface-schema.md](https://github.com/NeOMakinG/blood-react-native/blob/main/docs/interface-schema.md).

## blood-rn.json

```json
{
  "moduleName": "Hello",
  "bloodDir": "blood",
  "service": "blood_hello.Hello",
  "layer": "blood_hello.Hello.Live",
  "prefix": "bhello",
  "androidNamespace": "bloodhello",
  "iosModuleName": "BloodHello",
  "package": { "name": "blood-hello", "version": "0.0.1", "license": "MIT" }
}
```

| Key | Meaning |
|---|---|
| `moduleName` | PascalCase JS name; the wrapper exports it as `hello` |
| `bloodDir` | directory of the Blood package |
| `service`, `layer` | full Blood paths of the service and of the layer that implements it |
| `prefix` | prefix of the C symbols: `bhello_add` |
| `rtPrefix` | `blood build --rt-prefix`: prefix of the Blood runtime's symbols (default `<prefix>_rt`) |
| `headerName` | the C header from `blood build --emit-header`, which the C++ code includes (default `<prefix>.h`) |
| `cxxNamespace` | under `margelo::nitro` (default `blood`); dots separate levels |
| `androidNamespace` | under `com.margelo.nitro`; dots separate levels |
| `iosModuleName` | pod name, also the name of the Android C++ library |
| `package` | what `package.json` says: `name` (default `blood-hello` for `BloodHello`), `version` (`0.0.1`), `description`, `license` (`UNLICENSED`), `author`, `homepage`, `private` (`true`: npm refuses to publish it) |
| `androidMinSdk` | lowest Android API level (default and minimum 28) |
| `iosDeploymentTarget` | lowest iOS version (default and minimum `"17.0"`, for which Blood builds its libraries). The config plugin raises the app to it |
| `extraHybrids` | C++ files of your own Nitro objects, `Hybrid<Name>.cpp`, which the module also builds and registers. The header and the spec `<Name>.nitro.ts` are next to it |
| `handWritten` | generated files that you write yourself instead, for example `"package.json"` |
| `outputs` | `exports` (`<bloodDir>/exports.blood`), `spec` (`src/specs/<moduleName>.nitro.ts`), `index` (`src/index.ts`), `codec` (`src/codec.ts`, only written if the service uses lists, options, structs or enums), `nitroJson` (`nitro.json`), `cppHeader` and `cppSource` (`cpp/Hybrid<moduleName>.hpp`, `.cpp`), `cppBridge` (`cpp/BloodBridge.hpp`) |

Paths are relative to the configuration file and stay inside its directory. They can contain ASCII letters,
digits and `_ . / @ + -`. An output cannot be the configuration, the interface JSON or another generated file. The places of
the packaging files are fixed.

`generate` refuses to replace a file that it has not written: one without "Generated by blood-rn". Delete the file, or add it
to `handWritten`. This does not apply to `.blood-rn/`, where changes are always overwritten. `build` replaces only a C header from
Blood. No command writes or deletes through a symbolic link inside the module; the directory of the module may be one.

## Types

| Blood | JS |
|---|---|
| integers up to 32 bits, `f32`, `f64` | `number` |
| `i64`, `u64` | `bigint` |
| `bool`, `str` | `boolean`, `string` |
| `[u8]` parameter, `Vec<u8>` | `ArrayBuffer` |
| `Vec<T>` | `T[]` |
| `Option<T>` | `T \| undefined` (`null` is refused) |
| struct | `interface` with camelCase keys |
| enum without payloads | union of the variant names: `'Red' \| 'Green'` |

The last four cross as one `ArrayBuffer` per value, in the encoding of Blood's `bind.Pack`. The
wrapper writes and reads it, so the Nitro spec and the C++ code only see bytes. The interface JSON can
have version 1 or 2.

## Usage in an app

For [examples/hello-module](https://github.com/NeOMakinG/blood-react-native/blob/main/examples/hello-module):

```ts
import { hello, BloodError, BloodTrap, type Point } from 'blood-hello'

const a: Point = { x: 0, y: 0, label: 'a' }
const middle = hello.midpoint(a, { x: 2, y: 4, label: 'b' })

try {
  hello.checkedDiv(1, 0)
} catch (e) {
  if (e instanceof BloodError) console.log(e.type, e.message)        // type is 'DivByZero'
  else if (e instanceof BloodTrap) console.log(e.code, e.message)    // a bug in the Blood code, like an integer overflow
  else throw e
}
```

## Errors in JS

A failed Blood function throws `BloodError` (`type` is the name of the Blood error), and a trap
throws `BloodTrap` (`code`). The fields of an error are only text in `message`: `EmptyText { length: 2 }` has the type
`EmptyText`, but no property `length`. If the error itself is lost, for example because memory ran out, `type` is
`Unknown`. Two types do not come from the service: `OutOfMemory`, and `BadArgument` for malformed packed
bytes, which the wrapper never sends. An argument that does not fit its type throws another `Error`: a
`TypeError` from the wrapper for an `ArrayBuffer` and inside lists, options, structs and enums, an `Error` from
C++ or Nitro elsewhere.

## Refused names

A name in Blood becomes a name in C++ and in JS, so `generate` refuses some that Blood itself accepts, and says which. Rename them in Blood.
These are refused:

| Names | For | Examples |
|---|---|---|
| keywords of C++ | operations, parameters, structs, enums | `double`, `float`, `int`, `delete`, `new`, `default`, `register`, `union` |
| keywords of JS and TypeScript | same | `function`, `import`, `null`, `var`, `string`, `number`, `object`, `any` |
| macros of the C headers | same | `assert`, `errno`, `stdin`, `linux`, `unix` |
| members of every Nitro object | operations | `name`, `equals`, `dispose`, `to_string` |
| names of the generated code | structs, enums, the module | `Error`, `BloodError`, `Promise`, `Int64`, `ArrayBuffer` |
| names that start with `rn_` | operations, parameters | `rn_read` |
| two that are equal in camelCase | operations; parameters of one operation; fields of one struct | `get_1` and `get1` |

The camelCase form counts, also of the module: `Delete` is refused, because the wrapper would export it as `delete`. Fields of a struct
may be keywords. The full lists are in [src/names.ts](https://github.com/NeOMakinG/blood-react-native/blob/main/packages/cli/src/names.ts).

## Development

`npm ci && npm test`. Two of the tests compile the generated C++ against the real Nitro and JSI headers,
and run it and the TypeScript in Node with a real Blood library. They need `blood`, the headers of Node, a C++20 compiler and `npm ci` in
`examples/hello-module`; without these they are skipped, or fail if `CI` is set. After a change of the output, update the golden files with
`node test/update-golden.ts`, and the example with `node ../../packages/cli/dist/cli.js all --platform host` in `examples/hello-module`.

`npm run build` copies the Blood package `rn` from `blood/rn` to `dist/rn`, from where `sync` copies it into a module. After
a change in `blood/rn`, run both.
