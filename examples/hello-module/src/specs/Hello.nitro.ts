import type { HybridObject } from 'react-native-nitro-modules'

export interface Hello extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  add(a: number, b: number): number
  /** Benchmark: call into Blood and do nothing. */
  noop(): number
  /** Benchmark: FNV-1a over a buffer, computed in Blood. */
  fnv1a(data: ArrayBuffer): number
  /** Benchmark baseline: no-op in hand-written C++ (same Nitro path, no Blood). */
  noopCpp(): number
  /** Benchmark baseline: FNV-1a in hand-written C++. */
  fnv1aCpp(data: ArrayBuffer): number
}
