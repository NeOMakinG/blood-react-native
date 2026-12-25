import { NitroModules } from 'react-native-nitro-modules'
import type { CppHello } from './specs/CppHello.nitro'

/** Errors are plain `Error`s: tell them apart by message ("DivByZero", "Overflow"). */
export const cppHello = NitroModules.createHybridObject<CppHello>('CppHello')
