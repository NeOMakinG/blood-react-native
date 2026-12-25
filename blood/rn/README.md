# rn

Blood side of the React Native bridge. `@derive(rn.Module)` describes a `service` as JSON
(docs/interface-schema.md) and writes the functions its C exports call.

```blood
@derive(Show)
pub struct DivByZero {}

@derive(rn.Module)
pub service Hello {
    fn greet(name: str) -> str
    fn checked_div(a: i32, b: i32) -> i32 fails { DivByZero }
}
```

This emits `Hello.rn_interface() -> str` and one `Hello.rn_<op>` per operation. A deriver cannot
emit `@export`, so the generator writes those: see examples/hello-module/blood/exports.blood.

| Operation | C export |
|---|---|
| direct: returns a scalar or nothing, no `fails`, no packed parameter | same parameters, same return |
| buffered: every other | extra `(uint8_t *out, size_t cap)`, returns `uint64_t` |

A buffered call returns the result's size, or `UINT64_MAX` when it failed. Scalars are written to
`out` as little-endian bytes (`bool` is 1 byte); nothing is 0 bytes. If the size exceeds `cap`,
`out` is untouched and the result is stored; the operation never runs twice.

- `<prefix>_rn_read(out, cap)` consumes the stored result only when it fits (`cap >= size`).
  Otherwise it writes nothing, keeps the result and returns its size.
- `<prefix>_rn_error(out, cap)` gives `<ErrorName>: <Show text>` and does not consume it.
- Both return `UINT64_MAX` when nothing is stored. For `rn_error` that includes a failure whose
  message could not be stored (no memory). Check for it before allocating, and then use the message
  `unknown Blood error`.
- A buffered function without `fails` can still fail, with `OutOfMemory: result of <size> bytes` or
  ``BadArgument: parameter `xs` is malformed at byte 2 of 3``.
- A trap returns 0 and leaves the slot unspecified. Check `blood_last_trap_code()` first, after
  every call (`<rt>_last_trap_code()` with `--rt-prefix <rt>`), and do not read the slot after one.
- `str` parameters are decoded lossily (U+FFFD), but text inside a packed parameter must be valid.
  `str` results are not checked again: decode them
  lossily too.

Threading: results and messages live in one slot per OS thread. Read them on the thread that made
the call, before its next buffered call. Threads never see each other's slot. An unread result
stays in memory until that next buffered call or the thread's exit, so read it on error paths too.

An app with several Blood libraries must build each with its own `--rt-prefix` (docs/known-issues.md).

Types: `i8 i16 i32 i64 u8 u16 u32 u64 f32 f64 bool str`, `[u8]` parameters, `Vec<u8>` returns, and as
packed bytes `Vec<T>`, `Option<T>`, structs and fieldless enums. Structs and enums need
`@derive(bind.Pack)` and no other mark:

```blood
@derive(bind.Pack)
pub struct Point { x: f64, y: f64, label: str }
```

Compile errors, each naming the operation and the parameter, field or variant:

- tuples, maps, sets, `f16`, generic or recursive types, an `Option` directly in an `Option`, refined
  types, `[T]` other than `[u8]`;
- enums with payloads or without variants; structs that are empty, linear or have unnamed fields;
  `priv` fields and variants;
- two types with the same name, or two fields of a struct with the same JS name;
- `mut`/`move` parameters, mounts, linear errors and `rn_` names;
- two operations, or two parameters of one, with the same JS name (`get_x` and `getX`);
- an error type with `priv` fields or variants in an operation with several error types: the derived
  code has to rebuild the error to show it. A single such error type is fine.

Size limit: the compiler stops a derive that gets too big with `plan wired visit limit`. In Blood
0.0.22 that is at about 160 to 190 operations in one service (186 with `i32` parameters, 162 with
packed ones), fewer when they fail with several error types that have many variants. Split the
service.

Depend on it with `allow_ffi: true` (the slot is a small C file). Run `blood test` and
`ctest/run.sh` (failing allocators) here, examples/hello-module/blood/ctest/run.sh for the C ABI and
tests/two-libs/run.sh for two libraries in one program.
