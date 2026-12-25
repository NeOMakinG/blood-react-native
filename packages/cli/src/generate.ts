import type { Config } from './config.ts'
import type { Interface } from './interface.ts'
import { buildModel, usesCodec } from './model.ts'
import { emitCodecTs } from './emit/codec-ts.ts'
import { emitCppBridge, emitCppHeader, emitCppSource } from './emit/cpp-glue.ts'
import { emitExports } from './emit/exports.ts'
import { emitIndexTs } from './emit/index-ts.ts'
import { emitNitroJson } from './emit/nitro-json.ts'
import { emitNitroSpec } from './emit/nitro-spec.ts'

export interface GeneratedFile {
  /** Relative to the output directory, with "/" separators. */
  path: string
  content: string
}

/** All generated files. Pure: writing them is up to the CLI. */
export function generate(config: Config, iface: Interface): GeneratedFile[] {
  const model = buildModel(config, iface)
  const { outputs } = config
  return [
    { path: outputs.exports, content: emitExports(model) },
    { path: outputs.spec, content: emitNitroSpec(model) },
    { path: outputs.index, content: emitIndexTs(model) },
    ...(usesCodec(model) ? [{ path: outputs.codec, content: emitCodecTs() }] : []),
    { path: outputs.nitroJson, content: emitNitroJson(model) },
    { path: outputs.cppHeader, content: emitCppHeader(model) },
    { path: outputs.cppSource, content: emitCppSource(model) },
    { path: outputs.cppBridge, content: emitCppBridge(model) },
  ]
}
