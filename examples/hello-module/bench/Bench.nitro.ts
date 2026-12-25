import type { HybridObject } from 'react-native-nitro-modules'

/**
 * Hand-written C++ baselines for the benchmark: the same Nitro path as `Hello`, without Blood.
 * Get it with `NitroModules.createHybridObject<Bench>('Bench')`; `extraHybrids` in `blood-rn.json`
 * registers it.
 */
export interface Bench extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  noopCpp(): number
  /** FNV-1a over a buffer. */
  fnv1aCpp(data: ArrayBuffer): number
}
