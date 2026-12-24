# Benchmark plan

Rules: release builds, repeated runs, median with min..max, state emulator/simulator, publish the
JS source next to the numbers, report losses. Compare against: plain JS (best reasonable version),
hand-written Nitro C++, a Rust module through craby, and uniffi-bindgen-react-native.

Status: M1 has one workload (FNV-1a 1 MB) plus no-op call overhead (`bench/receipts/m1-rough.json`).

To do:
1. SIMD-friendly workload (byte search or base64 on 1 MB).
2. Allocation + branching workload: parse a 1 MB JSON/CSV and return a small summary. For JSON,
   compare with Hermes' native `JSON.parse`; we may lose, report it.
3. Binary size: what a Blood module adds per platform (APK arm64 .so, iOS .a/IPA) vs the same module in
   C++, and in Rust via craby if cheap.
4. Safety demo as a repo test: the same out-of-bounds bug in Blood (JS error) and in C++ (what actually happens).
5. Lines of code and hand-written files: Blood+bridge vs C++ vs craby vs uniffi-bindgen-react-native.
6. Callback rate, struct/list/string marshaling, async Promise round trip (after M3/M4).
