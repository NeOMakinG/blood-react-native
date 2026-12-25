# Interface description (`rn_interface()` JSON)

Emitted by the Blood `rn.Module` deriver and consumed by the generator. Current version: 2.

```json
{
  "version": 2,
  "module": "Hello",
  "service": "Hello",
  "types": [
    { "name": "Point", "kind": "struct", "fields": [
      { "name": "x", "type": "f64" },
      { "name": "y", "type": "f64" },
      { "name": "label", "type": "str" }
    ] },
    { "name": "Color", "kind": "enum", "variants": ["Red", "Green", "Blue"] }
  ],
  "functions": [
    {
      "name": "midpoint",
      "params": [
        { "name": "a", "type": { "kind": "named", "name": "Point" } },
        { "name": "b", "type": { "kind": "named", "name": "Point" } }
      ],
      "returns": { "kind": "named", "name": "Point" },
      "fails": [],
      "async": false
    },
    {
      "name": "find_name",
      "params": [
        { "name": "names", "type": { "kind": "list", "of": "str" } },
        { "name": "prefix", "type": "str" }
      ],
      "returns": { "kind": "option", "of": "str" },
      "fails": [],
      "async": false
    },
    {
      "name": "big_mul",
      "params": [{ "name": "a", "type": "i64" }, { "name": "b", "type": "i64" }],
      "returns": "i64",
      "fails": ["Overflow"],
      "async": false
    }
  ]
}
```

- `module`: JS-facing name (PascalCase), from the service name. `service`: the Blood service name.
- `types`: every struct and enum the functions use, each after the ones its own fields use. There are
  no cycles. May be `[]`. Fields and variants are in declaration order, which the wire format uses.
- `functions`: in the order of the service. `name` is the Blood name (snake_case).
- `returns`: a type expression or `"void"`.
- `fails`: error type names, sorted. Not empty means the call may throw a typed JS error.
- `async`: always `false` for now (M4).

## Versions

Version 1 has no `types` key, and its types are only the strings `i8 i16 i32 u8 u16 u32 f32 f64 bool
str bytes`. Everything else is the same, so a version 1 document stays valid and means what it did. A
generator should read both.

The deriver writes the lowest version that describes the service: 1 until a function uses `i64`,
`u64` or a type expression object, 2 from then on.

## Type expressions

| JSON | Blood | JS |
|---|---|---|
| `"i8" "i16" "i32" "u8" "u16" "u32" "f32" "f64"` | same | `number` |
| `"i64" "u64"` | same | `bigint` |
| `"bool"` | `bool` | `boolean` |
| `"str"` | `str` | `string` |
| `"bytes"` | `[u8]` parameter; `Vec<u8>` elsewhere | `ArrayBuffer` |
| `{"kind":"list","of":T}` | `Vec<T>` | `T[]` |
| `{"kind":"option","of":T}` | `Option<T>` | `T \| undefined` |
| `{"kind":"named","name":"Point"}` | the struct or enum of that name in `types` | object with camelCase keys; union of the variant names as strings |

`T` is any type expression, except that an option is never directly in an option. A list of `u8` is
always `"bytes"`. The glue has to refuse a `bigint` or `number` outside the Blood type's range.

## Marking types

Structs and enums derive `bind.Pack` (part of Blood's standard library). That is the only mark: the
deriver finds them through the operations that use them.

```blood
@derive(bind.Pack)
pub struct Point { x: f64, y: f64, label: str }

@derive(bind.Pack)
pub enum Color { Red, Green, Blue }
```

Without it the build stops with ``no impl of `bind.Pack` for `app.Point` ``. For a type that is only
used inside a list the text is ``no impl of the required trait for `app.Color` ``.

## C ABI per type (exported symbol `<prefix>_<fn>`)

| Type | C ABI parameter | Return |
|---|---|---|
| integers, floats, `bool` | same scalar | direct scalar, or little-endian bytes from a buffered function |
| `str`, `bytes` | `(const uint8_t *p, size_t n)`, the raw bytes | buffered, the raw bytes |
| list, option, struct, enum ("packed") | `(const uint8_t *p, size_t n)`, one packed value | buffered, one packed value |

`<prefix>` is the module's symbol prefix, `<rt>` the `--rt-prefix` the library was built with
(`blood` without one). Give every library its own: see
[Several Blood libraries in one app](#several-blood-libraries-in-one-app).

## Direct and buffered functions

A function is **direct** if it returns a scalar or nothing, has an empty `fails` and has no packed
parameter (that one could be malformed). Every other function is **buffered**: it takes the trailing `(uint8_t *out, size_t cap)` and returns `uint64_t`.

| Outcome of a buffered call | Returned | `out` |
|---|---|---|
| `str` / `bytes`, size <= `cap` | size in bytes | the bytes |
| packed value, size <= `cap` | size in bytes, at least 1 | the packed bytes |
| scalar, size <= `cap` | size in bytes | little-endian bytes: `bool` 1, `i64`/`u64` 8 |
| nothing | 0 | untouched |
| any result with size > `cap` | size in bytes | untouched; the result is stored, fetch it with `rn_read` |
| failure | `UINT64_MAX` | untouched; fetch the message with `rn_error` |
| trap | 0, which can also be a valid size | unspecified |

An empty `fails` does not mean a buffered call cannot fail. The bridge itself reports:

- `OutOfMemory: result of <size> bytes`, when a result larger than `cap` cannot be stored;
- ``BadArgument: parameter `<name>` is malformed at byte <at> of <n>``, when the bytes of a packed
  parameter are not exactly one value of its type. The operation did not run. With several bad
  parameters it names the first. Correct glue never causes this.

These two names are never in `fails`.

## Packed values

The encoding of Blood's `bind.Pack`: positional, without tags, names, padding or a version. Both
sides must come from the same interface JSON, which holds because they ship in one app.

| Type | Bytes |
|---|---|
| `bool` | 1 byte, 0 or 1 |
| `u8` | 1 byte |
| `u16 u32 u64` | varint |
| `i8 i16 i32 i64` | varint of the zigzag value `(x << 1) ^ (x >> 63)`, computed in 64 bits |
| `f32`, `f64` | 4 or 8 bytes, IEEE 754, little-endian |
| `str` | varint length in bytes, then UTF-8 |
| `bytes` | varint length, then the bytes |
| list | varint item count, then the items |
| option | `00` for none; `01`, then the value |
| enum | varint index of the variant, from 0 in declaration order |
| struct | its fields in declaration order |

A **varint** is unsigned LEB128: 7 bits per byte, lowest first, the high bit set on every byte but the
last. It must be the shortest form and fit the type. `i8` is a varint, `u8` is not.

| Value | Bytes (hex) |
|---|---|
| `300` as `u16` | `ac 02` |
| `0`, `-1`, `1`, `300` as `i32` | `00`, `01`, `02`, `d8 04` |
| `-2147483648` as `i32` | `ff ff ff ff 0f` |
| `i64` maximum | `fe ff ff ff ff ff ff ff ff 01` |
| `i64` minimum, `u64` maximum | `ff ff ff ff ff ff ff ff ff 01` |
| `"Zoë"` | `04 5a 6f c3 ab` |
| empty list | `00` |
| `[1, -1, 300]` as `Vec<i32>` | `03 02 01 d8 04` |
| `["a", ""]` | `02 01 61 00` |
| `None`; `Some("")`; `Some("hi")` | `00`; `01 00`; `01 02 68 69` |
| `Color.Blue` | `02` |
| `Point { x: 1.0, y: -2.5, label: "hi" }` | `00 00 00 00 00 00 f0 3f  00 00 00 00 00 00 04 c0  02 68 69` |

A list of `Point` is the count followed by the points, back to back; nothing marks where one ends.

Blood refuses (`BadArgument`) a value that ends early, bytes after the value, a varint that is too
long or too large, a `bool` or option byte above 1, an unknown variant index and invalid UTF-8. So no
bytes at all is never an empty list. Results are always well-formed.

## Reading results and messages

Each OS thread has one stored result and one stored message per library. Every buffered call first
drops both, then may store one of them. Direct calls leave them alone. Read on the thread that made
the call, before its next buffered call.

`uint64_t <prefix>_rn_read(uint8_t *out, size_t cap)`

- size <= `cap`: copies the result, returns its size and drops it. A second read finds nothing.
- size > `cap`: writes nothing, keeps the result and returns its size.
- nothing stored: returns `UINT64_MAX`.

`uint64_t <prefix>_rn_error(uint8_t *out, size_t cap)`

- Same, but never drops the message: it can be read again until the next buffered call.
- nothing stored: returns `UINT64_MAX`. This also happens right after a failed call, when there was
  no memory to store the message. So **check for `UINT64_MAX` before using the size to allocate**,
  and then use the message `unknown Blood error`.

Message format: `<ErrorName>: <Show text>`, for example `DivByZero: DivByZero {}`. `<ErrorName>` is
an entry of `fails`, `OutOfMemory` or `BadArgument`.

A stored result stays in memory until it is read completely, the thread makes its next buffered
call, or the thread exits. There is no separate reset export, so glue that gives up on a large
result (for example because its own allocation failed) keeps it alive until one of those happens.

## Text

- `str` parameters: invalid UTF-8 becomes U+FFFD before the operation sees it.
- `str` inside a packed parameter: invalid UTF-8 is refused with `BadArgument`. JS strings can hold
  lone surrogates, so convert with an encoder that replaces them.
- `str` results and messages: the bytes of a Blood `str`, which safe Blood code keeps valid. The
  exports do not check, so decode them lossily (invalid sequences become U+FFFD), never reject them.

## Traps

Call `<rt>_last_trap_code()` right after every export, on the same thread, before looking at the
return value. Not 0 means the call trapped; `<rt>_last_trap_msg()` has the text. After a trap the
stored result and message are unspecified: do not call `rn_read` or `rn_error` for that call. The
next buffered call starts clean.

## Several Blood libraries in one app

Build each library with its own `--rt-prefix NAME` (an ASCII letter, then up to 31 letters, digits
or `_`, not ending in `_`). It renames the runtime functions, here for `--rt-prefix aa_rt`:

```c
extern int32_t aa_rt_thread_enter(void);
extern void aa_rt_thread_leave(void);
extern int32_t aa_rt_last_trap_code(void);
extern const char *aa_rt_last_trap_msg(void);
extern int32_t aa_rt_cdylib_last_trap(void);
```

Each library then has its own runtime, trap record and stored results; a thread enters and leaves
each one separately. [tests/two-libs/run.sh](../tests/two-libs/run.sh) checks this. What goes wrong without it: [known-issues.md](known-issues.md).

## JS names

`get_x` becomes `getX`: underscores after the first letter or digit are dropped and the letter
that follows is upper-cased; everything else is kept. This applies to functions, parameters and
struct fields. Type and variant names are kept as they are. The deriver refuses two operations, two
parameters of one operation or two fields of one struct with the same JS name, and two types with the
same name (from different namespaces).

## Not in the JSON

The interface JSON does not carry the C symbol prefix, the service's full Blood path or the layer
name. They come from the generator configuration (`blood-rn.json`).
