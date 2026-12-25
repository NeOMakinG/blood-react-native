# What a trap leaves behind

Measured with Blood 0.0.22 on Linux x86-64 through the C ABI, not in an app. Reproduce with `./run.sh`.

- `traps.c` runs against the real library of `examples/hello-module`.
- `state.c` and `state/main.blood` cover what the hello module does not have: live heap values, `defer`,
  state that outlives a call, and a lock.
- `control.rs` does the same in Rust with `catch_unwind`.

A trap does not unwind. It jumps (`longjmp`) to the boundary of the `@export`, which records the trap and
returns zero.

## Summary

| question | answer |
|---|---|
| Do later calls work? | Yes. All results were correct after every run, also with 8 threads. |
| Does the hello module leak? | Not in these runs: 1,000,000 traps in a row add 0 KiB after the first 10,000 (+256 KiB, once). Its traps hold no heap value. |
| Do traps leak in general? | **Yes.** Every live heap value of the call leaks. A live 1024 B `Vec` costs 1040 B per trap, 101,560 KiB after 100,000 traps. |
| Does the leak go away when the thread exits? | No: +101,684 KiB after 10 threads that each trapped 10,000 times and exited. |
| Does `defer` run? | **No.** Blood documents this. So whatever a `defer` closes or releases stays open. |
| Are half-done changes undone? | No. In memory that the host owns, one side was changed and the other was not (a = 2, b = 1). |
| Are locks left held? | No, but the mutex is poisoned for good. A waiting thread wakes and traps, and every later call that takes the lock traps too. |
| Is the state of a layer consistent? | Yes when the layer builds it, because the generated `exports.blood` provides a new layer on every call. The old state leaks (4,688 KiB after 100,000 traps). |
| Is state in a `std.hot` box consistent? | It is lost, not half-changed. The box refuses later calls until the same thread puts a new value in. |
| What happens to a result waiting in the stash? | It stays until the next buffered call on that thread. It is not lost, and it does not add up: +1,028 KiB after 10,000 rounds with a 1 MiB result, which is one result. |

## Compared with Rust

100,000 caught panics with the same live 1024 B `Vec` add 4 KiB, because a panic unwinds and runs destructors.
A Rust mutex is also poisoned, but the caller can take the value out and repair it (`into_inner`). Here Rust is
better than Blood.

## What this means for a module

- A trap that happens now and then costs little. A trap that JS can cause in a loop, with a large list or string
  alive, is a memory leak. Report expected failures with `fails`: those run `defer` and free everything.
- The generated code unpacks list, string-list and struct arguments into Blood values before it calls the
  author's function. If that function traps, those values should leak too. This follows from the results above;
  the hello module has no such trap to measure.
- Nothing here keeps lasting state intact when the trapping call was changing it: a mutex becomes unusable, a box
  loses its value, and host memory keeps a half-done change. Check everything that can fail before the first change.

Upstream: [#950](https://github.com/anomalyco/blood/issues/950) (open) reports the same leak, and files that stay
open. Not tested here: Android and iOS, traps while a C callback is on the stack, and stack overflow.

## Blood tests

`(cd state && blood test)` checks the healthy behavior of the stateful layer and of `defer`. A trap ends a
`blood test`, so what comes after one can only be seen from the C host.

## Output

"ns per trap" is wall time divided by the number of traps, from one run. For the stash row it includes building
the 1 MiB result.

| trap | count | RSS before (KiB) | RSS after (KiB) | growth (KiB) | ns per trap |
|---|---|---|---|---|---|
| `add(INT32_MAX, 1)` | 10000 | 2928 | 3184 | +256 | 171 |
| `add(INT32_MAX, 1)` | 1000000 | 3248 | 3248 | +0 | 99 |
| `greet(NULL, 5)`, refused at entry | 10000 | 3248 | 3248 | +0 | 111 |
| `greet(NULL, 5)`, refused at entry | 1000000 | 3248 | 3248 | +0 | 112 |
| 8 threads, both kinds, healthy calls between | 10000 | 3248 | 3436 | +188 | 178 |
| 8 threads, both kinds, healthy calls between | 1000000 | 3436 | 3436 | +0 | 18 |
| 1 MiB result in the stash, then `add` traps | 10000 | 4460 | 5488 | +1028 | 57526 |

stash after a trap in `add`: the old result is still there
stash after a trap at the entry of `greet`: the old result is still there
all calls after the traps gave correct results

#### Live heap values

| how the call ends | live `Vec<u8>` | calls | RSS growth (KiB) | bytes per call |
|---|---|---|---|---|
| return | 1024 B | 100000 | +128 | 1 |
| trap | 1024 B | 10000 | +10156 | 1040 |
| trap | 1024 B | 100000 | +101560 | 1040 |
| return | 65536 B | 1000 | +0 | 0 |
| trap | 65536 B | 1000 | +63952 | 65487 |

10 threads, one after the other, 10000 traps with 1024 B each, then exit: +101684 KiB

#### defer

return: body ran = 1, defer ran = 1
trap: body ran = 1, defer ran = 0

#### State. `a * 1000 + b`; every operation should keep a == b

layer state, per call: before 1001, after a trap 1001
layer state, per call: 100000 traps leak +4688 KiB
host memory: after one good call and one trap a = 2, b = 1
std.hot box: before 1001, after a trap -1 (-1: not available), next bump is refused
std.hot box: refill on the same thread works, next bump works, state 0

#### A mutex held by the call that traps

before: 1001
holder: trap 4: trap: bounds_check in trapstate:trapstate.main.maybe_trap at main.blood:9: index 1 out of bounds for len 1
waiter: blocked, then woke, returned 0, trap 5: trap: requires_violation in std.sync.mutex_trap_unrecoverable at std/sync/mutex.blood:66
a later call: trap 5: trap: requires_violation in std.sync.mutex_trap_unrecoverable at std/sync/mutex.blood:66
a new lock: 1001, no trap

#### Control: Rust, release, catch_unwind

100000 panics with a live 1024 B Vec: +4 KiB
mutex: bump true, bump that panics false, next bump false
mutex: the value can still be taken out: a = 2, b = 1

## Rerunning the Rust control

`run.sh` skips the Rust control when there is no `rustc` on `PATH`. Install a toolchain (`curl https://sh.rustup.rs -sSf | sh`, minimal
profile) or point `RUSTC` at one, to reproduce the Rust numbers quoted above. The same goes for `bench/safety/run.sh`.
