# Results: what Blood through this bridge gives, measured

Date 2026-12-25. Blood 0.0.22, Nitro 0.37.2, Expo SDK 57 (RN 0.86.3), Hermes, **release** builds.
Medians of 9 runs; ranges are in the receipts. These are **iOS Simulator numbers on an Apple Silicon Mac (host CPU), not
device numbers**. Android numbers exist only for an x86_64 emulator running the arm64 app through binary
translation; they are kept in [receipts](receipts/m3-android-emulator-translated.txt) and are not used for any claim
(see "Open: Android" below).

Harness: [examples/app/bench.ts](../examples/app/bench.ts). Raw output: [receipts/m3-ios-sim-full.png](receipts/m3-ios-sim-full.png)
(JS, hand-written Nitro C++ and Blood in one app) and [craby-module/RESULTS.md](craby-module/RESULTS.md) (craby ran in its
own app, same cases and counts, same simulator, independent session; its harness discards return values).

## Speed on the iOS Simulator (ns per call unless stated)

| call | JS | hand-written Nitro C++ | Blood, generated | craby (Rust, opt 3) |
|---|---|---|---|---|
| noop | 11 | 73 | 91 | 73 |
| add | 15 | 89 | 107 | 98 |
| greet("World") | 58 | 126 | 196 | 137 |
| reverse 64 B | 1079 | 429 | 464 | 954 |
| reverse 1 MiB | 14.84 ms | 0.316 ms | 0.189 ms | 11.43 ms |
| fnv1a 1 MiB | 45.4 ms | 1.001 ms | 1.002 ms | 8.47 ms |
| checkedDiv(1,0) throws | 273 | 44,165 | 55,634 | 69,500 |

Blood on the raw generated Nitro object (without the generated TypeScript wrapper): noop 60 ns, add 75 ns.

Reading it:
- **The generated wrapper costs ~30 ns per call** (try/catch for typed errors and argument handling); the glue itself is on par with
  hand-written C++. On greet (+70 ns) the extra is UTF-8 handling and the buffered result protocol.
- **Heavy byte work is at parity or better**: the hash is identical to C++ (it is compiler-bound), and `reverse` of 1 MiB
  is faster than the C++ baseline in this app, but **do not read that as Blood beating C++**: the baseline is compiled by Xcode at its
  Release default `-Os`, which does not vectorize its `std::reverse_copy`; at `-O2` on the same Mac, the same C++ loop is 7-11% *faster*
  than this Blood version (`blood-reverse/README.md`). The first Blood `reverse` (a push loop) took 0.678 ms in this app against
  0.317 ms for C++ before it was rewritten with `write_spare_u8` + `push_with` (that earlier run's screenshot was not kept, so treat it as an observation, not a receipt).
- **Throwing is expensive in both native paths** (44-56 us vs 0.27 us in JS). Use typed errors for exceptional cases, not control flow.
- JS wins for tiny work (noop/add/greet) because a native call costs 60-100 ns; it loses by 40-80x on 1 MiB of byte work.
  Where exactly the crossover sits was not swept.
- craby's 1 MiB hash is 8.5 ms because of how its generated C++ copies the input, not because of Rust: its generated
  `fromJs` conversion and the by-value `rust::Vec` hand-off each copy 1 MiB one byte at a time (3.8 ms each);
  with one memcpy the same module takes 1.02 ms (measured breakdown in `craby-module/RESULTS.md`).

## Code you write (non-blank, non-comment lines; `bench/loc/RESULTS.md`, 7 functions, measured at commit 73a26a5)

| | module code | packaging | total |
|---|---|---|---|
| Blood (this repo) | 50 (the later 13-function module with the faster `reverse`: 86 lines in `loc/RESULTS.md`) | 359 (hand-written until M5) | 409 |
| Nitro C++ | 85 | 316 (`nitrogen init` scaffolds most of it) | 401 |
| Rust (craby) | 66 | 172 (`crabygen init` scaffolds it) | 238 |

The Blood module also carries a 545-line copy of the bridge's `rn` library (Blood 0.0.22 takes no path dependency
outside the workspace); that is not counted above. Without packaging Blood is the smallest; with packaging today craby is ahead and Blood
is level with C++. Milestone M5 (generated packaging) is what could change this. craby passes every number as f64 (i32 checks
are hand-written) and its errors are plain strings; Blood gets typed i32 and typed errors.

## Safety (`bench/safety/OUTPUT.md`, host Linux x86-64, not in an app)

| bug | Blood | C++ | Rust (craby) |
|---|---|---|---|
| out-of-bounds read | trap; process lives; later calls fine | garbage or SIGSEGV (ASan can miss it) | bounds check panics; craby's glue catches it |
| i32 overflow | trap (also in release) | wraps (undefined behavior) | wraps in release unless `overflow-checks = true` |

Versus craby, Blood has **no safety advantage today**; its only edge is overflow trapping by default (Rust needs a flag).
Rust cleans up after a failure; Blood does not (next section).

## Traps (`bench/traps/README.md`, host Linux x86-64, through the C ABI)

- 1,000,000 traps in a row: RSS flat (+0 KiB after a one-time 256 KiB), about 100 ns each; 8 threads fine; later calls correct.
- **A trap leaks every live heap value**: 100,000 traps with a 1 KiB list leaked about 104 MB (Rust: 4 KiB). Upstream issue #950.
  `defer` does not run on a trap, half-done changes are not undone, a lock held during a trap is poisoned (waiting threads trap).

## Size added by the same 7 functions (arm64, stripped; `bench/size/RESULTS.md`)

| | Blood | Nitro C++ | craby (Rust) |
|---|---|---|---|
| Android libraries in the APK | 294 KB | 156 KB | 531 KB (built with opt-level z; the speed table uses opt 3) |
| iOS app executable | 177 KB | 43 KB | 310 KB |
| compared with | app with Nitro | app with Nitro | app without Nitro |

If the shared Nitro runtime is counted too (Android +998 KB, iOS +402 KB), craby is the smallest of the three.
`libbhello.so` is 130 KB on Android (Blood runtime and the 7 functions together; not measured separately).

## Open: Android

On the translated emulator, *small* Blood calls are slow, including the raw object without the TS wrapper (noop 2458 ns vs 534 ns
for hand-written C++; byte-heavy calls such as the 1 MiB hash and reverse are fine); on iOS the same raw call is on par with C++. Early M1 numbers on the same emulator showed 597 vs 547 ns, so
something changed since then (generated glue, runtime prefix, or the Blood build). Binary translation may amplify it; I did not isolate
the cause and cannot without a physical arm64 device. **Treat Android call latency as unverified.**

## Verdict so far

On the iOS Simulator the generated bridge matches hand-written C++ on the hash and is 18-70 ns slower per call on tiny calls (wrapper ~30 ns). The case for it
is typed marshaling of structs, enums, lists, options, errors and 64-bit ints from one Blood service (not benchmarked here:
that path packs and unpacks in generated TypeScript), not speed and not safety versus Rust. craby is ahead today on setup
friction, total lines and total size.
