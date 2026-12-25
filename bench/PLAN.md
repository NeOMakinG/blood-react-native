# Benchmark plan

Rules: release builds, repeated runs, median with min..max, state emulator/simulator, publish the
JS source next to the numbers, report losses. Compare against: plain JS (best reasonable version),
hand-written Nitro C++, a Rust module through craby, and uniffi-bindgen-react-native.

Status: speed is measured on the iOS Simulator and on one real Android phone for call overhead, short strings, `reverse` and FNV-1a over 1 MiB, and errors, against
JS and hand-written Nitro C++ on both, and craby on the simulator only (craby was not measured on the phone). The numbers are in [RESULTS.md](RESULTS.md). uniffi-bindgen-react-native was not compared.

Done:

3. Binary size: what the same 7 functions add per platform in Blood, C++ and Rust. [size/RESULTS.md](size/RESULTS.md)
4. Safety: the same out-of-bounds read and overflow in Blood, C++ and Rust. [safety/OUTPUT.md](safety/OUTPUT.md)
5. Lines of code and hand-written files. [loc/RESULTS.md](loc/RESULTS.md)

To do:

1. SIMD-friendly workload (byte search or base64 on 1 MB).
2. Allocation + branching workload: parse a 1 MB JSON/CSV and return a small summary. For JSON,
   compare with Hermes' native `JSON.parse`; we may lose, report it.
6. Struct, list and string marshaling (possible since M3); callback rate and async Promise round trip (after M4).
