import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseConfig, type Config } from './config.ts'
import { UserError } from './problems.ts'

/** What may already be in the directory of a new module. */
const HARMLESS = ['.git', '.DS_Store', 'LICENSE', 'README.md']

/** Names that the sample service declares or derives itself, and a keyword of Blood that is a usable name elsewhere. */
const SAMPLE_NAMES = ['DivByZero', 'Show', 'Self']

export interface Scaffold {
  config: Config
  /** The two files that belong to the author. */
  files: { path: string; content: string }[]
}

/**
 * The configuration and a sample service for a new module, named after its directory. That may have the files of an
 * `init` that failed: it is recognized by its configuration, the first file to be written.
 */
export function scaffold(dir: string): Scaffold {
  const name = basename(resolve(dir)).toLowerCase()
  const words = name.replace(/^(react-native-|blood-)+/, '').split('-')
  if (!words.every((word) => /^[a-z][a-z0-9]*$/.test(word))) {
    throw new UserError(`cannot name a module after the directory "${name}": use words of letters and digits, like "my-module"`)
  }
  const moduleName = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('')
  const bloodPackage = `blood_${words.join('_')}`
  const namespace = `blood${words.join('')}`
  if (SAMPLE_NAMES.includes(moduleName)) {
    throw new UserError(`"${moduleName}" already has a meaning in the sample service; choose another directory name than "${name}"`)
  }
  const json = {
    moduleName,
    bloodDir: 'blood',
    service: `${bloodPackage}.${moduleName}`,
    layer: `${bloodPackage}.${moduleName}.Live`,
    prefix: `b${words.join('')}`,
    cxxNamespace: namespace,
    androidNamespace: namespace,
    iosModuleName: `Blood${moduleName}`,
    package: { name, version: '0.0.1' },
  }
  const configuration = `${JSON.stringify(json, null, 2)}\n`
  checkTaken(dir, configuration)
  return {
    // Fails if the name is not usable, for example because it is a keyword.
    config: parseConfig(json, { config: 'blood-rn.json for this name', interface: 'interface.json', outDir: dir }),
    files: [
      { path: 'blood-rn.json', content: configuration },
      { path: 'blood/main.blood', content: sampleService(bloodPackage, moduleName) },
    ],
  }
}

/** Fails if the directory has files, unless they are from an `init` with the same configuration. */
function checkTaken(dir: string, configuration: string): void {
  const taken = existsSync(dir) ? readdirSync(dir).filter((name) => !HARMLESS.includes(name)) : []
  if (taken.length === 0) return
  if (!taken.includes('blood-rn.json')) {
    throw new UserError(`${dir} is not empty (it has ${taken.sort().slice(0, 3).join(', ')})`)
  }
  if (readFileSync(join(dir, 'blood-rn.json'), 'utf8') !== configuration) {
    throw new UserError(`${dir} already has a module with its own blood-rn.json; run \`npm install && blood-rn all\` there`)
  }
}

function sampleService(bloodPackage: string, service: string): string {
  return `namespace ${bloodPackage};

/// Becomes a BloodError in JS. Its Show text is the message.
@derive(Show)
pub struct DivByZero {}

/// What JS sees: each operation becomes a function of the generated TypeScript object.
@derive(rn.Module)
pub service ${service} {
    fn add(a: i32, b: i32) -> i32
    fn greet(name: str) -> str
    fn divide(a: i32, b: i32) -> i32 fails { DivByZero }
}

pub layer ${service}.Live: ${service} {
    fn add(a: i32, b: i32) -> i32 { a + b }
    fn greet(name: str) -> str { "Hello, $name!" }
    fn divide(a: i32, b: i32) -> i32 fails { DivByZero } {
        if b == 0 { fail DivByZero {} }
        a / b
    }
}

/// \`blood-rn extract\` runs this to learn the operations.
pub fn main() needs { std.sys.Env, std.sys.Stdio } fails { std.sys.IoError } {
    let args = std.os.args()
    if args.len() == 1 && args[0] == "--rn-interface" { std.sys.Stdio.write_out(${service}.rn_interface())? }
}

test "the service through its layer" {
    provide { ${service}.Live } {
        assert ${service}.add(40, 2) == 42
        assert ${service}.greet("Blood") == "Hello, Blood!"
        assert (${service}.divide(7, 2) ?? -1) == 3
        assert (${service}.divide(7, 0) ?? -1) == -1
    }
}
`
}
