# Type mapping

What a type in a Blood service becomes in C and in TypeScript. The deriver and `blood-rn generate` refuse every type that is not
in these tables.

## Supported types

Scalars, text and bytes:

| Blood | C ABI | TypeScript | Range and checks |
|---|---|---|---|
| `i8` | `int8_t` | `number` | -128 to 127 |
| `i16` | `int16_t` | `number` | -32768 to 32767 |
| `i32` | `int32_t` | `number` | -2147483648 to 2147483647 |
| `u8` | `uint8_t` | `number` | 0 to 255 |
| `u16` | `uint16_t` | `number` | 0 to 65535 |
| `u32` | `uint32_t` | `number` | 0 to 4294967295 |
| `i64` | `int64_t` | `bigint` | -2^63 to 2^63 - 1 |
| `u64` | `uint64_t` | `bigint` | 0 to 2^64 - 1 |
| `f32` | `float` | `number` | rounded to the nearest `f32`, no check; see [Numbers](#numbers) |
| `f64` | `double` | `number` | every number, also `NaN` and the infinities |
| `bool` | `bool` | `boolean` | |
| `str` | pointer and length, UTF-8 | `string` | see [Strings](#strings) |
| `[u8]` as a parameter | pointer and length | `ArrayBuffer` | see [Bytes](#bytes) |
| `Vec<u8>` everywhere else | pointer and length | `ArrayBuffer` | see [Bytes](#bytes) |
| no return type | nothing | `void` | |

Composed types. They cross as one packed value, pointer and length:

| Blood | TypeScript | Needs |
|---|---|---|
| `Vec<T>` | `T[]` | |
| `Option<T>` | `T \| undefined` | |
| `struct` | an exported `interface` with camelCase keys | `@derive(bind.Pack)` |
| `enum` without payloads | a union of the variant names: `'Red' \| 'Green' \| 'Blue'` | `@derive(bind.Pack)` |

The C column is for parameters. A result has the same C type if the function is direct; otherwise it arrives in a buffer
([architecture.md](architecture.md#results-and-failures-over-the-c-abi)). The bytes of packed values are described in
[interface-schema.md](interface-schema.md#packed-values).

For example:

```blood
@derive(bind.Pack)
pub struct Point { x: f64, y: f64, label: str }

@derive(rn.Module)
pub service Hello {
    fn midpoint(a: Point, b: Point) -> Point
    fn find_name(names: Vec<str>, prefix: str) -> Option<str>
    fn big_mul(a: i64, b: i64) -> i64 fails { Overflow }
}
```

```ts
export interface Point {
  x: number
  y: number
  label: string
}

hello.midpoint(a: Point, b: Point): Point
hello.findName(names: string[], prefix: string): string | undefined
hello.bigMul(a: bigint, b: bigint): bigint    // Throws BloodError: Overflow.
```

## Numbers

- An integer parameter refuses fractions, `NaN`, the infinities and values out of range. Nothing is rounded or wrapped.
- An `f32` rounds as `Math.fround` does: `0.1` arrives as `0.10000000149011612`, and a number far beyond the range of `f32`, like `1e300` or
  `-1e300`, as `Infinity` or `-Infinity` (values only slightly above the largest `f32` round to it, as `Math.fround` does). `NaN` and the infinities stay what they are. Nothing is refused.
- 64-bit integers are always `bigint`, for parameters and results. A `number` is refused, and so is a `bigint` out of range.
- An integer overflow inside Blood is a trap, not a wrapped value ([errors.md](errors.md#bloodtrap)).

The errors for refused values are in [errors.md](errors.md#wrong-arguments).

## Strings

- JS strings cross as UTF-8 with a length, so `'\0'` is an ordinary character.
- A Blood operation always sees valid UTF-8. Invalid input becomes U+FFFD. A lone surrogate, which a JS string can hold but UTF-8
  cannot, therefore does not survive the trip.
- Results and error messages are decoded the same way: invalid bytes become U+FFFD and never throw. Safe Blood code does not
  produce any.
- The message of a `BloodError` can contain `'\0'` too. The message of a `BloodTrap` ends at its first `'\0'`, because Blood hands it over
  as a C string.

For arbitrary bytes use `[u8]` and `Vec<u8>`, not `str`.

## Bytes

- **A `[u8]` parameter is not copied.** Blood reads the memory of the `ArrayBuffer` during the call. It cannot change it, because `mut`
  parameters are refused.
- **A `Vec<u8>` result is copied out of Blood**, once if it has up to 256 bytes, twice above that: into the stash, and from there into
  the C++ buffer. JS gets that buffer without another copy, and owns it.
- **Inside a packed value bytes are copied**, by the wrapper and by Blood. For large data, use a parameter of type
  `[u8]` and a `Vec<u8>` result instead of a field.
- **Only an `ArrayBuffer` is accepted** for a direct `[u8]` parameter. For anything else, also a `Uint8Array`, a `DataView` or a `SharedArrayBuffer`, the wrapper throws a
  `TypeError` that names the parameter, before Blood runs. Pass `array.buffer` if the array covers its whole buffer, or else a `slice` of it.
  The Nitro object under the wrapper has no such check in release builds, so do not call it with anything else.
  Bytes inside a struct or list are checked with `instanceof ArrayBuffer` and fail with a `TypeError` too, but without the parameter name for exotic values.

A list of `u8` is always bytes: `Vec<u8>` is an `ArrayBuffer`, never `number[]`. `Vec<i8>` is `number[]`.

## Lists, options, structs, enums

- They nest: `Vec<Option<str>>`, `Option<Vec<u64>>`, a struct in a list in a struct.
- `Option<T>`: `None` is `undefined`. **`null` is refused.** An `Option` field is a required key in TypeScript: `label: string | undefined`,
  not `label?: string`. At runtime a missing key counts as `undefined`.
- Struct fields: `max_len` becomes `maxLen`. Extra keys of the object are ignored. A result is a plain object, not a class.
- Enum variants keep their Blood names. Any other string is refused.
- Everything is copied, and each call writes or reads the whole value.

`@derive(bind.Pack)` is the mark that a type needs for crossing the bridge (comparing enum values with `==` in Blood code also needs `Eq`). Without it the Blood compiler reports
``no impl of `bind.Pack` for ...`` at the `@derive(rn.Module)` line ([interface-schema.md](interface-schema.md#marking-types)).

## Refused types

The deriver stops the build with a message that names the operation and the parameter or field.

| Type | Instead |
|---|---|
| `[T]` other than `[u8]` | `Vec<T>` |
| `Vec<u8>` as a parameter | `[u8]` |
| `[u8]` as a result | `Vec<u8>` |
| tuples | a struct |
| `Map`, and other types of the standard library | a list of structs |
| enums with payloads | a struct with an enum and `Option` fields |
| `Option<Option<T>>` | JS has only one `undefined`; put the inner one in a struct |
| generic types and operations, like `Box<i32>` | a type without parameters |
| recursive types | a list with indexes |
| refined types | the base type, and a check in the operation |
| structs without fields, or with unnamed or `priv` fields; linear types | a struct with public, named fields |
| enums without variants, or with `priv` variants | |
| `f16` | `f32` |
| `mut` and `move` parameters | return the new value |

Also refused: two types with the same name from different namespaces, two error types with the same name in one operation, and mounted
services. There are no callbacks, promises, streams or object handles. A service can have about 160 operations before the compiler gives up
([known-issues.md](known-issues.md)).

## Names

Operations, parameters and struct fields become camelCase: `checked_div` is `checkedDiv`. Types and variants keep their names. The
rule is in [interface-schema.md](interface-schema.md#js-names).

Some names are valid in Blood but not in C++ or JS, or belong to Nitro or to the generated code: `delete`, `double`, `name`,
`dispose`, `Promise`, everything that starts with `rn_`. The CLI refuses them and says which; rename them in Blood. The table is in
[the CLI's README](../packages/cli/README.md#refused-names).
