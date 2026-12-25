# Errors

A call can fail in three ways. All of them are synchronous throws, and later calls work.

| JS class | Meaning | Look at | After it |
|---|---|---|---|
| `BloodError` | the operation failed as declared with `fails { ... }` | `type` | clean |
| `BloodTrap` | a bug in the Blood code: overflow, index out of bounds, failed assertion | `code`, `message` | leaks, see [below](#what-a-trap-leaves-behind) |
| another `Error` | the arguments do not fit, or the module is built wrong | `message` | clean |

```ts
import { hello, BloodError, BloodTrap } from 'blood-hello'

try {
  hello.checkedDiv(1, 0)
} catch (e) {
  if (e instanceof BloodError) console.log(e.type, e.message)       // DivByZero, 'DivByZero {}'
  else if (e instanceof BloodTrap) console.log(e.code, e.message)   // report it like a crash
  else throw e                                                      // a mistake of the caller
}
```

Both classes are exported by each generated module. Two modules have classes of their own, so `instanceof` with the class of one
module does not match the errors of another.

## BloodError

```blood
@derive(Show)
pub struct EmptyText { length: i32 }

fn first_word(text: str) -> str fails { EmptyText }
```

- `type`: the name of the Blood error, here `'EmptyText'`. Compare this one. The comment of each function in `src/index.ts` lists the
  names that it can throw.
- `message`: what the error's `Show` prints, here `'EmptyText { length: 2 }'`. It arrives whole, also with a `'\0'` in it: Nitro reads the
  messages of C++ exceptions as C strings, so the generated C++ writes `\0` for a NUL and `\\` for a backslash, and the wrapper undoes that.
  Only code that calls the Nitro object under the wrapper sees the escaped text.

**The fields cross only as text.** There is no `e.length`. Do not parse the message, because it is made for people. If the app needs
the value, return it in a struct, or declare one error for each case.

Three values of `type` come from the bridge and not from your service:

| `type` | When |
|---|---|
| `OutOfMemory` | there was no memory to store a result. `message`: `result of <size> bytes` |
| `BadArgument` | the packed bytes of a list, option, struct or enum were malformed. The generated wrapper never sends such bytes; you only see this when you call the Nitro object under it. `message`: ``parameter `xs` is malformed at byte 0 of 0`` |
| `Unknown` | the call failed, but its message was lost, for example without memory. `message`: `unknown Blood error` |

## BloodTrap

Blood traps when code breaks a rule that is checked at runtime, for example an integer overflow or an index out of bounds. The export
catches the trap, and the app continues.

- `code`: the number of the trap kind.
- `message`: Blood's text, with the kind and the function and mostly also the file and line, for example
  `trap: integer_overflow in blood_hello:blood_hello.add at main.blood:3`. Blood hands it over as a C string, so it ends at the first `'\0'`.

Codes that the tests and measurements of this repository have seen, with Blood 0.0.22:

| `code` | Kind |
|---|---|
| 1 | `integer_overflow` |
| 4 | `bounds_check` |
| 5 | `requires_violation` |
| 9 | `assertion_failed` |

Blood defines the numbers, and a new version can change them. Do not branch on them; log the message.

## Wrong arguments

TypeScript refuses most of them. At runtime, the check that sees the value first throws:

| Argument | Checked by | Example |
|---|---|---|
| lists, options, structs, enums, and all inside them | the wrapper: a `TypeError` | `xs[]: expected an integer from -2147483648 to 2147483647`, `Point.y: expected a number`, `c: expected one of Red, Green, Blue` |
| `ArrayBuffer` | the wrapper: a `TypeError` | `data: expected an ArrayBuffer`; for a `Uint8Array` or another view it adds to pass `view.buffer` |
| integers up to 32 bits | the generated C++ | `Hello.add(...): a: expected an integer from -2147483648 to 2147483647` |
| `bigint` out of range; a value of the wrong JS type, also `undefined` for a missing argument | Nitro and JSI | their own text, after `Hello.bigMul(...): ` |

Blood has not run when one of these is thrown. The texts are not an interface; do not compare them.

Three messages mean that the parts of the module do not fit together, for example because the Blood library in the app is older than the
generated code: `unexpected result size: the Blood library does not match this code`, the same with `unexpected result at byte N of M`, and
`Blood lost the result of a call`. Run `blood-rn all`, install the module again and rebuild the app
([packaging.md](packaging.md#after-a-change-of-the-module)).

## What a trap leaves behind

A trap is **not** an exception with cleanup. It jumps out of the call without unwinding:

- **Memory leaks.** Every heap value that was alive in the call is lost, also when the thread exits. With one live 1024-byte `Vec` that is
  1040 bytes per trap, about 104 MB after 100,000 traps. A trap without live heap values leaked nothing in 1,000,000 repetitions.
- **`defer` does not run.** What it would close or release stays open.
- **Half-done changes stay.** Of two fields that belong together, one can have the new value and the other the old one.
- **A lock that the call held is poisoned for good.** Threads that wait for it, and all later ones, trap too.
- State that the layer builds is not affected, because each call gets a new layer. The old state leaks.

This was measured with Blood 0.0.22 on Linux x86-64 through the C ABI, not in an app. Traps under a C callback and stack overflow were not
tested. The method and all numbers are in [bench/traps](../bench/traps/README.md). The leak is known upstream:
[#950](https://github.com/anomalyco/blood/issues/950).

## Guidance

- **Declare what can go wrong.** Bad input, a missing entry or a failed parse belongs in `fails { ... }`. Such errors run `defer` and
  free everything.
- **Check before you calculate.** If an argument from JS can overflow an integer or leave the bounds of a list, test it and `fail`. A trap
  that JS can cause in a loop is a memory leak.
- **Keep services stateless.** If you must change something that outlives the call, do every check that can fail before the first change.
- **Treat a `BloodTrap` as a bug.** Report it with its message and fix the Blood code. Do not use it to retry or as control flow.
- **Do not throw in hot paths.** An error that crosses to JS took about 56 microseconds on the iOS Simulator, against 0.1 for a normal small
  call ([bench/RESULTS.md](../bench/RESULTS.md)). For an expected "nothing found", return an `Option`.

How errors cross the C ABI is described in [interface-schema.md](interface-schema.md#reading-results-and-messages) and
[its section on traps](interface-schema.md#traps).
