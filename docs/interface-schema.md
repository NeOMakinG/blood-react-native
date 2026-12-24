# Interface description (`rn_interface()` JSON)

Emitted by the Blood `rn.Module` deriver and consumed by the generator. Version 1.

```json
{
  "version": 1,
  "module": "Hello",            // JS-facing name (PascalCase), from the service name
  "service": "Hello",           // Blood service name
  "functions": [
    {
      "name": "add",            // Blood fn name (snake_case); JS name is camelCase
      "params": [{ "name": "a", "type": "i32" }],
      "returns": "i32",         // or "void"
      "fails": [],              // error type names; non-empty => may throw typed JS error
      "async": false            // M4
    }
  ]
}
```

Types in M2: `i8 i16 i32 u8 u16 u32 f32 f64 bool str bytes`.
`i64/u64` map to JS `bigint` (M3). `bytes` is `[u8]` for params and `Vec<u8>` for returns.
Later milestones add `struct`, `enum`, `list<T>`, `option<T>`.

## C ABI per type (exported symbol `<prefix>_<fn>`)

| Blood type | C ABI param | Return |
|---|---|---|
| ints/floats/bool | same scalar | direct scalar |
| str / bytes in | `(const uint8_t *p, size_t n)` | n/a |
| str / bytes out | extra trailing `(uint8_t *out, size_t cap)` param | function returns `uint64_t` total size, `UINT64_MAX` on failure |

`<prefix>` is the module's symbol prefix, `<rt>` the `--rt-prefix` the library was built with
(`blood` without one). Give every library its own: see "Several Blood libraries in one app".

## Direct and buffered functions

A function is **direct** if it returns a scalar or nothing and has an empty `fails`. Every other
function is **buffered**: it takes the trailing `(uint8_t *out, size_t cap)` and returns `uint64_t`.

| Outcome of a buffered call | Returned | `out` |
|---|---|---|
| `str` / `bytes`, size <= `cap` | size in bytes | the bytes |
| scalar of a fallible function, size <= `cap` | size in bytes | little-endian bytes (`bool` is 1 byte) |
| nothing, from a fallible function | 0 | untouched |
| any result with size > `cap` | size in bytes | untouched; the result is stored, fetch it with `rn_read` |
| failure | `UINT64_MAX` | untouched; fetch the message with `rn_error` |
| trap | 0, which can also be a valid size | unspecified |

An empty `fails` does not mean a buffered call cannot fail: when a result larger than `cap` cannot
be stored, the call fails with the message `OutOfMemory: result of <size> bytes`.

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
an entry of `fails`, or `OutOfMemory`.

A stored result stays in memory until it is read completely, the thread makes its next buffered
call, or the thread exits. There is no separate reset export, so glue that gives up on a large
result (for example because its own allocation failed) keeps it alive until one of those happens.

## Text

- `str` parameters: invalid UTF-8 becomes U+FFFD before the operation sees it.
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
each one separately. tests/two-libs/run.sh checks this. What goes wrong without it: known-issues.md.

## JS names

`get_x` becomes `getX`: underscores after the first letter or digit are dropped and the letter
that follows is upper-cased; everything else is kept. The deriver refuses a service where two
operations, or two parameters of one operation, end up with the same JS name.

## Not in the JSON

The interface JSON does not carry the C symbol prefix, the service's full Blood path or the layer
name. They come from the generator configuration (`blood-rn.json`).
