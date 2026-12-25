import type { NativeModule } from 'craby-modules';
import { NativeModuleRegistry } from 'craby-modules';

export interface Spec extends NativeModule {
  add(a: number, b: number): number;
  noop(): number;
  fnv1a(data: ArrayBuffer): number;
  isEven(n: number): boolean;
  greet(name: string): string;
  reverse(data: ArrayBuffer): ArrayBuffer;
  checkedDiv(a: number, b: number): number;
}

export default NativeModuleRegistry.getEnforcing<Spec>('CrabyHello');
