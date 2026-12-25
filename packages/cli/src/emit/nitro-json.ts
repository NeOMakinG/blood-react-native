import { hybridName } from '../layout.ts'
import type { Model } from '../model.ts'
import { MARKER } from './header.ts'

/** Nitrogen 0.37 configuration. Nitrogen ignores the key "//". */
export function emitNitroJson(model: Model): string {
  const { moduleName, cxxNamespace, androidNamespace, iosModuleName } = model.config
  const names = (dotted: string): string => dotted.split('.').map((part) => JSON.stringify(part)).join(', ')
  const hybrid = (name: string): string =>
    `"${name}": { "all": { "language": "c++", "implementationClassName": "Hybrid${name}" } }`
  const hybrids = [moduleName, ...model.config.extraHybrids.map(hybridName)].map(hybrid)
  return `{
  "//": "${MARKER}",
  "$schema": "https://nitro.margelo.com/nitro.schema.json",
  "cxxNamespace": [${names(cxxNamespace)}],
  "ios": { "iosModuleName": "${iosModuleName}" },
  "android": { "androidNamespace": [${names(androidNamespace)}], "androidCxxLibName": "${iosModuleName}" },
  "autolinking": ${hybrids.length === 1 ? `{ ${hybrids[0]} }` : `{\n${hybrids.map((entry) => `    ${entry}`).join(',\n')}\n  }`},
  "ignorePaths": ["**/node_modules"]
}
`
}
