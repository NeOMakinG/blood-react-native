import type { HybridObject } from 'react-native-nitro-modules'

/** Hand-written C++ baselines for the benchmark: the same Nitro path as `Hello`, without Blood. */
export interface Bench extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  noopCpp(): number
  /** FNV-1a over a buffer. */
  fnv1aCpp(data: ArrayBuffer): number
}
