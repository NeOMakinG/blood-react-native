# blood-rn

Generates the React Native binding of a Blood service that has `@derive(rn.Module)`.

It writes the Blood exports, the C++ class that calls them, the Nitro spec of that class, `nitro.json`
and the TypeScript wrapper with its codec. [examples/hello-module](../../examples/hello-module) is its output, plus the Android
and iOS build files, which are still written by hand.

```sh
blood-rn extract     # runs `blood run . -- --rn-interface` in bloodDir, writes interface.json
blood-rn generate    # writes the binding; --check only compares, and exits with 1 on a difference
nitrogen             # generates the C++ base class from the Nitro spec
blood build . --emit staticlib --rt-prefix bhello_rt --emit-header ../cpp/bhello.h -o libbhello.a
```

Run `blood build` in `bloodDir`, with `cdylib` instead of `staticlib` for Android. `--rt-prefix` must be
the `rtPrefix` of the configuration, because the C++ code calls the runtime functions by that name.

`main` of the Blood package must print `<Service>.rn_interface()` when it gets `--rn-interface`.
After renaming or removing an operation, delete the generated `exports.blood` before `extract`: it no
longer compiles. The JSON is described in [docs/interface-schema.md](../../docs/interface-schema.md).

## blood-rn.json

```json
{
  "moduleName": "Hello",
  "bloodDir": "blood",
  "service": "blood_hello.Hello",
  "layer": "blood_hello.Hello.Live",
  "prefix": "bhello",
  "androidNamespace": "bloodhello",
  "iosModuleName": "BloodHello"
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
| `outputs` | `exports` (`<bloodDir>/exports.blood`), `spec` (`src/specs/<moduleName>.nitro.ts`), `index` (`src/index.ts`), `codec` (`src/codec.ts`, only written if the service uses lists, options, structs or enums), `nitroJson` (`nitro.json`), `cppHeader` and `cppSource` (`cpp/Hybrid<moduleName>.hpp`, `.cpp`), `cppBridge` (`cpp/BloodBridge.hpp`) |

Paths are relative to the configuration file and stay inside its directory. They can contain ASCII letters,
digits and `_ . / @ + -`. An output cannot be the configuration or the interface JSON.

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

## Errors in JS

A failed Blood function throws `BloodError` (`type` is the name of the Blood error), and a trap
throws `BloodTrap` (`code`). If the error itself is lost, for example because memory ran out, `type` is
`Unknown`. Two types do not come from the service: `OutOfMemory`, and `BadArgument` for malformed packed
bytes, which the wrapper never sends. An argument that does not fit its type throws another `Error`: a
`TypeError` from the wrapper inside lists, options, structs and enums, an `Error` from C++ or Nitro
elsewhere.

Names that clash in JS or C++ (`get_1` and `get1`, `delete`), or with the generated code (a struct or
module named `Error` or `Int64`), are refused by `generate`.

## Development

`npm ci && npm test`. Two of the tests compile the generated C++ against the real Nitro and JSI headers,
and run it and the TypeScript in Node with a real Blood library. They need `blood`, the headers of Node, a C++20 compiler and `npm ci` in
`examples/hello-module`; without these they are skipped, or fail if `CI` is set. After a change of the output, update the golden files with
`node dist/cli.js generate --config test/fixtures/blood-rn.json --out test/golden`.
