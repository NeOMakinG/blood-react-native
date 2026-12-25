# craby: benchmark and profile

- iOS Simulator (iOS 26.3) on an Apple M4 Mac, Xcode 26.3, Release, Hermes, React Native 0.86.3, craby 0.1.0-rc.8, cxx 1.0.206.
- **Rust: `opt-level = 3`** for every number in this file, LTO, 1 codegen unit. The `Cargo.toml` in this directory keeps craby's
  default, `"z"`. Change that line to repeat the runs.
- C++: `-Os`, from Xcode's Release configuration. `opt-level` does not change it.
- Same cases, iteration counts and harness as [`examples/app/bench.ts`](../../examples/app/bench.ts).
  Only JS and craby ran here, so there is no Blood or Nitro column.

## Benchmark

Median of 9 runs [min..max], per call. Launch 1 of the final app.

| case | JS | Rust (craby) |
|---|---|---|
| `noop` | 10 ns [10..11] | 73 ns [73..75] |
| `add` | 15 ns [15..16] | 98 ns [97..101] |
| `greet("World")` | 58 ns [57..63] | 137 ns [136..141] |
| `reverse` 64 B | 1062 ns [1056..1067] | 954 ns [942..979] |
| `reverse` 1 MiB | 14.461 ms [14.309..14.696] | 11.427 ms [11.322..12.234] |
| `fnv1a` 1 MiB | 45.519 ms [45.125..45.739] | 8.469 ms [8.440..8.655] |
| `checkedDiv(1, 0)` throws | 289 ns [286..395] | 69522 ns [69428..70659] |

A throw in craby is a Rust panic, and the panic handler also prints a message to stderr each time. Its cost was not profiled.

## Where the time of `fnv1a` 1 MiB goes

Timers in the generated C++ and around the hash, inside the app, median of 100 calls ([`profile/instrument.py`](profile/instrument.py)).
"Bulk" replaces the two copies by one `memcpy` and a move. Nothing else changes.

| step | as generated | bulk |
|---|---|---|
| find the ArrayBuffer (JSI) and reserve | < 0.001 ms | < 0.001 ms |
| copy 1, `fromJs`: ArrayBuffer to `rust::Vec` | 3.761 ms | 0.046 ms |
| copy 2, `rust::Vec` passed by value to the cxx function | 3.763 ms | 0 (moved) |
| cxx call into Rust | 0.961 ms | 0.974 ms |
| of which the hash | 0.956 ms | 0.970 ms |
| result to JS | < 0.001 ms | < 0.001 ms |
| free copy 1 | 0.004 ms | < 0.001 ms |
| **total** | **8.483 ms** | **1.020 ms** |

**Cause: both copies append one byte at a time, and each byte makes 4 calls into Rust.** They are 89% of the time.

- `fromJs` in `bridging-generated.hpp` runs `std::copy(data, data + size, std::back_inserter(vec))`. The copy constructor of
  `rust::Vec` in `cxx.h` does the same. It runs because the generated call passes `arg0` without `std::move`.
- `back_inserter` ends in `Vec::emplace_back`, which calls `size`, `reserve_total`, `data` and `set_len`. The disassembly has these
  4 calls. Each one goes to a function in the Rust library, so the C++ compiler cannot turn the loop into a `memcpy`.
- 3.76 ms for 1048576 bytes is 3.6 ns per byte. The same copy with `memcpy` takes 0.046 ms.
- A sampling profile of the app without timers agrees: of 3483 samples in `fnv1A`, 1546 (44%) are in `fromJs`, 1538 (44%) in the
  copy constructor and 399 (11%) in the cxx call.

The spec is not the cause: it already uses `ArrayBuffer`, which craby maps to `Vec<u8>`. `number[]` was not measured.

## Raw output

Two launches of the final app. An earlier launch gave 8.215 ms [8.186..8.316] for `fnv1a` and 71 ns for `noop`.
One launch is left out: it had a console attached and the Mac was busy.

```
### clean3.app run=bench bulk=0 load before: { 3.22 7.17 11.54 }
ios dev=false median of 9 runs [min..max], per call
-- noop
  JS                            10 ns [10 ns..11 ns]
  Rust (craby)                  73 ns [73 ns..75 ns]
-- add
  JS                            15 ns [15 ns..16 ns]
  Rust (craby)                  98 ns [97 ns..101 ns]
-- greet("World")
  JS                            58 ns [57 ns..63 ns]
  Rust (craby)                 137 ns [136 ns..141 ns]
-- reverse 64 B
  JS                          1062 ns [1056 ns..1067 ns]
  Rust (craby)                 954 ns [942 ns..979 ns]
-- reverse 1 MiB
  JS                        14.461 ms [14.309 ms..14.696 ms]
  Rust (craby)              11.427 ms [11.322 ms..12.234 ms]
-- fnv1a 1 MiB
  JS                        45.519 ms [45.125 ms..45.739 ms]
  Rust (craby)               8.469 ms [8.440 ms..8.655 ms]
-- checkedDiv(1,0) throws
  JS                           289 ns [286 ns..395 ns]
  Rust (craby)               69522 ns [69428 ns..70659 ns]
load after: { 2.46 6.43 11.04 }

### clean3.app run=bench bulk=0 load before: { 2.46 6.43 11.04 }
ios dev=false median of 9 runs [min..max], per call
-- noop
  JS                            10 ns [10 ns..10 ns]
  Rust (craby)                  75 ns [73 ns..75 ns]
-- add
  JS                            15 ns [15 ns..15 ns]
  Rust (craby)                 101 ns [100 ns..102 ns]
-- greet("World")
  JS                            60 ns [59 ns..66 ns]
  Rust (craby)                 141 ns [138 ns..146 ns]
-- reverse 64 B
  JS                          1017 ns [1011 ns..1029 ns]
  Rust (craby)                 957 ns [939 ns..987 ns]
-- reverse 1 MiB
  JS                        14.414 ms [14.264 ms..14.524 ms]
  Rust (craby)              11.225 ms [11.137 ms..11.399 ms]
-- fnv1a 1 MiB
  JS                        45.170 ms [44.951 ms..45.490 ms]
  Rust (craby)               8.419 ms [8.376 ms..8.553 ms]
-- checkedDiv(1,0) throws
  JS                           283 ns [278 ns..389 ns]
  Rust (craby)               69631 ns [69130 ns..70497 ns]
load after: { 2.49 5.92 10.64 }
```

The profile: without timers, with timers, and with timers and the bulk copy.

```
### clean3.app run=hash bulk=0 load before: { 2.49 5.92 10.64 }
fnv1a 1 MiB: 2224 calls, mean 8.995 ms
load after: { 2.32 5.56 10.34 }

### prof3.app run=hash bulk=0 load before: { 2.32 5.56 10.34 }
fnv1a 1 MiB: 2350 calls, mean 8.511 ms
load after: { 2.13 5.26 10.10 }
PROF AS GENERATED, median of 100 calls
PROF JSI: find the ArrayBuffer        0.0000 ms [0.0000..0.0003]
PROF reserve                          0.0003 ms [0.0003..0.0020]
PROF copy 1 (fromJs)                  3.7614 ms [3.5880..3.9703]
PROF copy 2 (rust::Vec by value)      3.7631 ms [3.6435..3.9327]
PROF cxx call into Rust, all          0.9610 ms [0.9432..1.0926]
PROF   of which the hash              0.9563 ms [0.9395..1.0880]
PROF result to JS                     0.0000 ms [0.0000..0.0001]
PROF free copy 1                      0.0036 ms [0.0030..0.0073]
PROF total                            8.4831 ms [8.1815..8.8741]

### prof3.app run=hash bulk=1 load before: { 2.20 5.22 10.05 }
fnv1a 1 MiB: 19342 calls, mean 1.034 ms
load after: { 2.29 4.94 9.78 }
PROF BULK COPY + MOVE, median of 100 calls
PROF JSI: find the ArrayBuffer        0.0000 ms [0.0000..0.0001]
PROF reserve                          0.0003 ms [0.0003..0.0012]
PROF copy 1 (fromJs)                  0.0456 ms [0.0425..0.0623]
PROF copy 2 (rust::Vec by value)      0.0000 ms [0.0000..0.0000]
PROF cxx call into Rust, all          0.9736 ms [0.9535..1.0425]
PROF   of which the hash              0.9698 ms [0.9497..1.0372]
PROF result to JS                     0.0000 ms [0.0000..0.0001]
PROF free copy 1                      0.0000 ms [0.0000..0.0001]
PROF total                            1.0197 ms [0.9988..1.0877]
```

The sampling profile, on the JS thread, 5 s at 1 ms. The linker merged identical functions, so `rust_vec$bool` is also `rust_vec$u8`.

```
cxxbridge1$rust_vec$bool$reserve_total                              822
cxxbridge1$rust_vec$bool$data_const                                 617
cxxbridge1$rust_vec$bool$set_len                                    602
cxxbridge1$rust_vec$bool$len                                        583
craby$crabyhello$bridging$cxxbridge1$206$craby_hello_fnv_1_a        398
rust::cxxbridge1::Vec<unsigned char>::size() const                  168
rust::cxxbridge1::Vec<unsigned char>::Vec(Vec const&)               128
facebook::react::Bridging<rust::Vec<unsigned char>>::fromJs         100
rust::cxxbridge1::Vec<unsigned char>::emplace_back                   62
```

## Repeat

```sh
# in a copy of bench/craby-module, with opt-level = 3 in craby-hello/Cargo.toml
python3 profile/instrument.py craby-hello                       # only for the profile
(cd craby-hello && npx crabygen build)
# build app-integration as in README.md, then
xcrun simctl install <udid> <path to CrabyRNExample.app>
xcrun simctl launch <udid> dev.bloodrn.craby -run bench         # or: -run hash, for 20 s of fnv1a
sample <pid> 5 1 -file sample.txt                               # during -run hash, without instrument.py
SIMCTL_CHILD_CRABY_PROF_BULK=1 xcrun simctl launch --stderr=prof.txt <udid> dev.bloodrn.craby -run hash
```
