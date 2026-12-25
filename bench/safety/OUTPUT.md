# The same two bugs in Blood, C++ and Rust

`byte_at(data, i)` reads a buffer at an index from input, without a check. `add(a, b)` adds two `i32`, without
a check. One C host (`driver.c`) calls each version through the same C ABI, triggers the bug, then calls both
functions again. Reproduce with `./run.sh` (set `RUSTC` if `rustc` is not on `PATH`).

| | out-of-bounds read | `i32` overflow | later calls |
|---|---|---|---|
| Blood | trap 4 with file, line, index and length | trap 1 with file and line | work |
| C++ `-O2` | returns 0 or another allocation's byte (99), or SIGSEGV if far | wraps in this build; it is undefined behavior | work, unless killed |
| C++ with ASan + UBSan | stops the process; misses index 32, which lands in a live allocation | reported, continues | not after an ASan report |
| Rust release, panic reaches `extern "C"` | SIGABRT | wraps silently | killed |
| Rust debug, panic reaches `extern "C"` | SIGABRT | SIGABRT | killed |
| Rust release, `catch_unwind` | panic caught, with index and length | wraps silently | work |
| Rust release, `catch_unwind`, `overflow-checks=on` | panic caught | panic caught | work |
| Rust release, `panic=abort` | SIGABRT, `catch_unwind` has no effect | wraps silently | killed |

A trapped Blood call returns zero, as the output shows. The host must read `last_trap_code` to tell the
trap from a real zero. The generated glue in `examples/hello-module/cpp` does this and throws a JS error.

## Verdict

**Against C++**, Blood turns both bugs into an error that JS can catch. C++ needs an explicit check at each
place: `vector::at` for the read, `__builtin_add_overflow` for the sum (`bench/cpp-nitro` does the second).

**Against Rust through craby**, for these two bugs:

- Out-of-bounds read: nothing yet. Rust checks the index too, and craby wraps every generated call in
  `catch_unwind` (`crates/lib/src/ffi.rs`), so JS gets an error and the app continues.
- Overflow: Blood traps by default in release builds. Rust release builds wrap silently, and the
  `bench/craby-module` profile does not change that. `overflow-checks = true` in `Cargo.toml` closes the gap,
  as does `checked_add`, which `bench/craby-module` uses.
- The trap boundary is in the language: every Blood `@export` has one (except `signal_safe` ones), with no wrapper and no
  `panic = "unwind"` to keep. In craby the generator supplies it, so a craby author gets the same result.
- The trap message names the function and the line. craby gives JS the panic message, without the location;
  Rust prints the location to stderr.

**What Rust gives that Blood does not:**

- Cleanup after the failure. A Rust panic unwinds, so destructors run. A Blood trap jumps to the boundary:
  `defer` is skipped and live heap values leak. See the measurements in `bench/traps/README.md`.
- Maturity. Blood 0.0.22 calls itself early pre-alpha, and its SECURITY.md says that the ownership checker
  still accepts some unsafe programs.

**The same in both:** the boundary trusts the pointer and length that the C or C++ glue passes. Neither
language can check them. A real crash (a stray pointer in the glue) still kills the app.

## Output

Linux x86-64. `run.sh` replaces addresses and process ids, and cuts stack dumps.

```text
## Blood (blood 0.0.22 (#22a8a91f, store vintage #97d9c993))
$ blood oob 7
byte_at([10, 11, 12, 13], 7) = 0
  trap 4: trap: bounds_check in bugs:bugs.main.byte_at at main.blood:5: index 7 out of bounds for len 4
still running: byte_at(data, 3) = 13, add(40, 2) = 42
  no trap
[exit 0]
$ blood oob 32
byte_at([10, 11, 12, 13], 32) = 0
  trap 4: trap: bounds_check in bugs:bugs.main.byte_at at main.blood:5: index 32 out of bounds for len 4
still running: byte_at(data, 3) = 13, add(40, 2) = 42
  no trap
[exit 0]
$ blood oob 4000000000
byte_at([10, 11, 12, 13], 4000000000) = 0
  trap 4: trap: bounds_check in bugs:bugs.main.byte_at at main.blood:5: index 4000000000 out of bounds for len 4
still running: byte_at(data, 3) = 13, add(40, 2) = 42
  no trap
[exit 0]
$ blood overflow 2147483647 1
add(2147483647, 1) = 0
  trap 1: trap: integer_overflow in bugs:bugs.main.add at main.blood:8
still running: byte_at(data, 3) = 13, add(40, 2) = 42
  no trap
[exit 0]

## C++, -O2 (g++ (Ubuntu 15.2.0-16ubuntu1) 15.2.0)
$ cpp oob 7
byte_at([10, 11, 12, 13], 7) = 0
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ cpp oob 32
byte_at([10, 11, 12, 13], 32) = 99
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ cpp oob 4000000000
Segmentation fault (core dumped)
[process killed: SIGSEGV]
$ cpp overflow 2147483647 1
add(2147483647, 1) = -2147483648
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]

## C++, -O1 -g -fsanitize=address,undefined
$ cpp-san oob 7
==PID==ERROR: AddressSanitizer: heap-buffer-overflow on address 0x... at pc 0x... bp 0x... sp 0x...
READ of size 1 at 0x... thread T0
0x... is located 3 bytes after 4-byte region [0x...,0x...)
allocated by thread T0 here:
SUMMARY: AddressSanitizer: heap-buffer-overflow bugs.cpp:4 in bug_byte_at
[exit 1]
$ cpp-san oob 32
byte_at([10, 11, 12, 13], 32) = 99
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ cpp-san oob 4000000000
AddressSanitizer:DEADLYSIGNAL
==PID==ERROR: AddressSanitizer: SEGV on unknown address 0x... (pc 0x... bp 0x... sp 0x... T0)
==PID==The signal is caused by a READ memory access.
SUMMARY: AddressSanitizer: SEGV bugs.cpp:4 in bug_byte_at
[exit 1]
$ cpp-san overflow 2147483647 1
bugs.cpp:6:52: runtime error: signed integer overflow: 2147483647 + 1 cannot be represented in type 'int'
add(2147483647, 1) = -2147483648
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]

## Rust, debug, panic reaches extern "C" (rustc 1.101.0)
$ rust-debug oob 7
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 7
thread '<unnamed>' panicked at /rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/core/src/panicking.rs:225:5:
panic in a function that cannot unwind
thread caused non-unwinding panic. aborting.
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-debug oob 32
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 32
thread '<unnamed>' panicked at /rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/core/src/panicking.rs:225:5:
panic in a function that cannot unwind
thread caused non-unwinding panic. aborting.
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-debug oob 4000000000
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 4000000000
thread '<unnamed>' panicked at /rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/core/src/panicking.rs:225:5:
panic in a function that cannot unwind
thread caused non-unwinding panic. aborting.
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-debug overflow 2147483647 1
thread '<unnamed>' panicked at bugs.rs:9:5:
attempt to add with overflow
thread '<unnamed>' panicked at /rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/core/src/panicking.rs:225:5:
panic in a function that cannot unwind
thread caused non-unwinding panic. aborting.
Aborted (core dumped)
[process killed: SIGABRT]

## Rust, release (-O), panic reaches extern "C" (rustc 1.101.0)
$ rust-release oob 7
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 7
thread '<unnamed>' panicked at /rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/core/src/panicking.rs:225:5:
panic in a function that cannot unwind
thread caused non-unwinding panic. aborting.
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-release oob 32
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 32
thread '<unnamed>' panicked at /rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/core/src/panicking.rs:225:5:
panic in a function that cannot unwind
thread caused non-unwinding panic. aborting.
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-release oob 4000000000
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 4000000000
thread '<unnamed>' panicked at /rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/core/src/panicking.rs:225:5:
panic in a function that cannot unwind
thread caused non-unwinding panic. aborting.
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-release overflow 2147483647 1
add(2147483647, 1) = -2147483648
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]

## Rust, release (-O), catch_unwind at the boundary (rustc 1.101.0)
$ rust-guarded oob 7
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 7
byte_at([10, 11, 12, 13], 7) = 0
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ rust-guarded oob 32
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 32
byte_at([10, 11, 12, 13], 32) = 0
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ rust-guarded oob 4000000000
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 4000000000
byte_at([10, 11, 12, 13], 4000000000) = 0
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ rust-guarded overflow 2147483647 1
add(2147483647, 1) = -2147483648
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]

## Rust, release (-O -C overflow-checks=on), catch_unwind at the boundary (rustc 1.101.0)
$ rust-guarded-checks oob 7
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 7
byte_at([10, 11, 12, 13], 7) = 0
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ rust-guarded-checks oob 32
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 32
byte_at([10, 11, 12, 13], 32) = 0
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ rust-guarded-checks oob 4000000000
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 4000000000
byte_at([10, 11, 12, 13], 4000000000) = 0
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
$ rust-guarded-checks overflow 2147483647 1
thread '<unnamed>' panicked at bugs.rs:9:5:
attempt to add with overflow
add(2147483647, 1) = 0
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]

## Rust, release (-O -C panic=abort), catch_unwind at the boundary (rustc 1.101.0)
$ rust-guarded-abort oob 7
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 7
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-guarded-abort oob 32
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 32
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-guarded-abort oob 4000000000
thread '<unnamed>' panicked at bugs.rs:5:5:
index out of bounds: the len is 4 but the index is 4000000000
Aborted (core dumped)
[process killed: SIGABRT]
$ rust-guarded-abort overflow 2147483647 1
add(2147483647, 1) = -2147483648
still running: byte_at(data, 3) = 13, add(40, 2) = 42
[exit 0]
```
