import type { HybridObject } from 'react-native-nitro-modules'

export interface CppHello extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  add(a: number, b: number): number
  noop(): number
  fnv1a(data: ArrayBuffer): number
  isEven(n: number): boolean
  greet(name: string): string
  reverse(data: ArrayBuffer): ArrayBuffer
  checkedDiv(a: number, b: number): number
}
