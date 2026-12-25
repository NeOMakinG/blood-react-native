# ADR 0001: Use Nitro Modules as the JSI layer

Status: accepted (2026-12-24)

## Context

Blood exports a plain C ABI (`@export`, `--emit staticlib|cdylib`). We need a JSI layer that
registers a module on iOS and Android, works with Expo dev builds, and supports Promises,
ArrayBuffers, callbacks, structs, enums and optionals.

Options studied (prior art read from source):

| | Nitro | Plain C++ TurboModule (craby-style) | uniffi-bindgen-react-native |
|---|---|---|---|
| Coupled to a language | No | Craby is Rust/cxx-bound; the approach itself is not | Yes: UniFFI ABI |
| Registration | iOS fully generated; Android two small stubs | Hand-rolled `+load` and JNI OnLoad per module | Shared host module |
| Type system | Structs, enums, variants, optionals, callbacks, Promise | Whatever we write by hand | Rich, but UniFFI only |
| Zero-copy ArrayBuffer | Both directions | Craby: Rust to JS only | Copies |
| Expo | Dev client / prebuild | Same | Same |

## Decision

Use **Nitro** (`react-native-nitro-modules`, pinned to 0.37.2). Our generator emits a
`.nitro.ts` spec, `nitro.json`, and a C++ `HybridX` implementation that calls the Blood C ABI.
`nitrogen` generates the JSI bindings and the platform registration.

## Consequences

- We do not hand-write JSI glue or platform registration. Nitro owns that surface.
- Errors reach JS as plain `Error` with a message; we add typed errors in the TS wrapper by
  encoding an error code in the message prefix.
- Nitro `main` (1.0 alpha) has breaking changes. We pin 0.37.2 and track migration in [pinned-versions.md](../pinned-versions.md).
- New Architecture only, and a development build is required (no Expo Go). We ship an Expo config plugin for the Android and iOS build settings.
- Risk: single-maintainer upstream. Mitigation: the Blood C ABI and the interface description stay independent of Nitro, so the glue can be swapped.
