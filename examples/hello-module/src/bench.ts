import { NitroModules } from 'react-native-nitro-modules'
import type { Bench } from './specs/Bench.nitro'

export const bench = NitroModules.createHybridObject<Bench>('Bench')
