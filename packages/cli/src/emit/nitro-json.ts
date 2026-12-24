import type { Model } from '../model.ts'

/** Nitrogen 0.37 configuration. JSON has no comments, so this file has no "generated" header. */
export function emitNitroJson(model: Model): string {
  const { moduleName, cxxNamespace, androidNamespace, iosModuleName } = model.config
  const names = (dotted: string): string => dotted.split('.').map((part) => JSON.stringify(part)).join(', ')
  return `{
  "$schema": "https://nitro.margelo.com/nitro.schema.json",
  "cxxNamespace": [${names(cxxNamespace)}],
  "ios": { "iosModuleName": "${iosModuleName}" },
  "android": { "androidNamespace": [${names(androidNamespace)}], "androidCxxLibName": "${iosModuleName}" },
  "autolinking": { "${moduleName}": { "all": { "language": "c++", "implementationClassName": "Hybrid${moduleName}" } } },
  "ignorePaths": ["**/node_modules"]
}
`
}
