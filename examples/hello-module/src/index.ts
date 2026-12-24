import { NitroModules } from 'react-native-nitro-modules'
import type { Hello } from './specs/Hello.nitro'

export const hello = NitroModules.createHybridObject<Hello>('Hello')
