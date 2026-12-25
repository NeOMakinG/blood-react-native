import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { compareVersions, type Config } from './config.ts'
import { contained, containedFile } from './files.ts'
import { builtFiles } from './layout.ts'
import { UserError } from './problems.ts'
import { commandsOnPath, isOnPath, runTool, type Machine } from './tools.ts'

export type Target = 'android' | 'ios' | 'host'

/** The first clang that Blood can use. */
const MIN_CLANG = 16
/** The first NDK that Blood's Android target supports. */
const MIN_NDK = 27

export const PLATFORMS = ['all', 'android', 'ios', 'host', 'none']

/** `all` means the platforms an app can run on, as far as this computer can build them. */
export function targets(platform: string, { os }: Machine): Target[] {
  switch (platform) {
    case 'all':
      if (os === 'darwin') return ['android', 'ios']
      console.log('skipping ios, which needs macOS')
      return ['android']
    case 'none':
      return []
    default:
      return [platform as Target]
  }
}

function requireBlood(machine: Machine): void {
  if (!isOnPath('blood', machine)) throw new UserError('`blood` was not found on PATH; install Blood first')
}

/** Fails unless Blood can compile and run code on this computer, as `extract` and the host build do. */
export function requireHostBlood(machine: Machine): void {
  requireBlood(machine)
  // Xcode has a clang for the Mac. The Android build uses the one of the NDK.
  if (machine.os !== 'linux' || machine.env['BLOOD_CC']) return
  const clang = findClang(machine)
  if (clang !== undefined && !(clang.version < MIN_CLANG)) return
  const problem = clang === undefined ? '`clang` was not found on PATH' : `\`${clang.command}\` is version ${clang.version}, which is too old`
  throw new UserError(
    `${problem}: Blood needs clang ${MIN_CLANG} or newer to compile. On Debian or Ubuntu: \`sudo apt install clang lld\` ` +
      '(if that version is older, see https://apt.llvm.org), on Fedora: `sudo dnf install clang lld`, on Arch: `sudo pacman -S clang lld`. ' +
      'To use another clang for host builds, put `clang-<version>` on PATH (BLOOD_CC also works for host builds, but not for Android, where it is ignored)',
  )
}

/** The clang that Blood picks: the `clang-<version>` with the highest version, or else `clang`, even if that one is newer. */
function findClang(machine: Machine): { command: string; version: number } | undefined {
  const versions = commandsOnPath(machine).flatMap((name) => /^clang-(\d+)$/.exec(name)?.[1] ?? []).map(Number)
  if (versions.length > 0) {
    const version = Math.max(...versions)
    return { command: `clang-${version}`, version }
  }
  if (!isOnPath('clang', machine)) return undefined
  const { stdout } = spawnSync('clang', ['--version'], { encoding: 'utf8', env: machine.env })
  // NaN if it does not say: then Blood finds out.
  return { command: 'clang', version: Number(/\bversion (\d+)/.exec(stdout ?? '')?.[1]) }
}

/** Fails if a tool is missing, before anything is built. Returns the environment for `buildTargets`. */
export function prepare(list: Target[], machine: Machine): Machine {
  if (list.length === 0) return machine
  requireBlood(machine)
  if (list.includes('host')) requireHostBlood(machine)
  if (list.includes('ios')) {
    if (machine.os !== 'darwin') throw new UserError('the ios platform needs macOS with Xcode')
    if (!isOnPath('xcodebuild', machine)) {
      throw new UserError('`xcodebuild` was not found on PATH; install Xcode, then select it with xcode-select')
    }
  }
  if (!list.includes('android')) return machine
  return { ...machine, env: { ...machine.env, ANDROID_NDK_HOME: findNdk(machine) } }
}

/** `ANDROID_NDK_HOME`, or else the newest NDK of the Android SDK. */
function findNdk({ os, env }: Machine): string {
  const install = `install NDK r${MIN_NDK} or newer in Android Studio (SDK Manager, SDK Tools)`
  const fail = (problem: string, solution: string): never => {
    throw new UserError(`${problem}: ${solution}${os === 'darwin' ? '. To build for iOS only, add `--platform ios`' : ''}`)
  }
  const isOld = (revision: string): boolean => Number.parseInt(revision) < MIN_NDK

  const chosen = env['ANDROID_NDK_HOME']
  if (chosen) {
    if (!isDirectory(chosen)) fail(`ANDROID_NDK_HOME is not a directory: ${chosen}`, install)
    const revision = ndkRevision(chosen)
    if (revision === undefined) return fail(`ANDROID_NDK_HOME has no source.properties of an NDK: ${chosen}`, install)
    if (isOld(revision)) fail(`the NDK in ANDROID_NDK_HOME is ${revision}, which is too old`, install)
    return resolve(chosen)
  }
  const sdk = env['ANDROID_HOME'] || env['ANDROID_SDK_ROOT']
  if (!sdk) {
    return fail('the Android NDK was not found', `${install}, then set ANDROID_HOME to the SDK or ANDROID_NDK_HOME to the NDK`)
  }
  const directory = join(resolve(sdk), 'ndk')
  const newest = (isDirectory(directory) ? readdirSync(directory) : [])
    .map((name) => ({ path: join(directory, name), revision: ndkRevision(join(directory, name)) }))
    .filter((ndk): ndk is { path: string; revision: string } => ndk.revision !== undefined)
    .sort((a, b) => compareVersions(a.revision, b.revision))
    .at(-1)
  if (newest === undefined) return fail(`there is no NDK in ${directory}`, install)
  if (isOld(newest.revision)) fail(`the newest NDK in ${directory} is ${newest.revision}, which is too old`, install)
  return newest.path
}

/** Like "27.1.12297006", or undefined if `directory` has no NDK, for example after an installation that was stopped. */
function ndkRevision(directory: string): string | undefined {
  const file = join(directory, 'source.properties')
  const properties = existsSync(file) ? readFileSync(file, 'utf8') : ''
  // Every package of the SDK has such a file.
  if (!/^Pkg\.Desc\s*=.*\bNDK\b/m.test(properties)) return undefined
  return /^Pkg\.Revision\s*=\s*(\d+(\.\d+)*)/m.exec(properties)?.[1]
}

const isDirectory = (path: string): boolean => existsSync(path) && statSync(path).isDirectory()

/** Fails if an output is not ours to replace, before anything is built. */
function checkOutputs({ header, androidLibrary, xcframework }: ReturnType<typeof builtFiles>, root: string, list: Target[]): void {
  if (list.length === 0) return
  const file = containedFile(root, header)
  // Blood writes this comment itself.
  if (existsSync(file) && !readFileSync(file, 'utf8').includes('Generated by blood build')) {
    throw new UserError(
      `${header} exists and does not come from \`blood build\`. Delete it, or choose another headerName in blood-rn.json`,
    )
  }
  if (list.includes('android')) containedFile(root, androidLibrary)
  if (list.includes('ios')) contained(root, xcframework)
}

/** Replaces `path` in the module by a copy of `source`. The previous one stays until that is complete. */
function replaceDirectory(source: string, root: string, path: string): void {
  const target = resolve(root, path)
  // Next to the target: the temporary directory can be on another disk, and then a rename does not work.
  const copy = `${target}.new`
  rmSync(copy, { recursive: true, force: true })
  try {
    cpSync(source, copy, { recursive: true })
  } catch (e) {
    rmSync(copy, { recursive: true, force: true })
    throw new UserError(`cannot write ${path}: ${(e as Error).message}`)
  }
  rmSync(target, { recursive: true, force: true })
  renameSync(copy, target)
}

/** Builds the Blood library where Gradle and CocoaPods expect it, and its C header. */
export function buildTargets(config: Config, root: string, list: Target[], machine: Machine): void {
  const bloodDir = resolve(root, config.bloodDir)
  const files = builtFiles(config)
  const inRoot = (file: string): string => relative(bloodDir, resolve(root, file))
  checkOutputs(files, root, list)

  const blood = (target: string | undefined, emit: 'cdylib' | 'staticlib', output: string): void => {
    mkdirSync(dirname(resolve(bloodDir, output)), { recursive: true })
    mkdirSync(dirname(resolve(root, files.header)), { recursive: true })
    const args = [
      'build', '.', ...(target === undefined ? [] : ['--target', target]), '--emit', emit, '-o', output,
      '--rt-prefix', config.rtPrefix, '--emit-header', inRoot(files.header),
    ]
    // Blood looks for the package from its working directory, not from the path it is given.
    // Blood prefers BLOOD_CC over the NDK's clang for every target, and a host clang cannot compile for Android.
    const { BLOOD_CC: _hostCompiler, ...withoutCc } = machine.env
    const env = target === 'android-arm64' ? withoutCc : machine.env
    runTool('blood', args, bloodDir, { ...machine, env })
  }

  const temporary = mkdtempSync(join(tmpdir(), 'blood-rn-'))
  try {
    for (const target of list) {
      switch (target) {
        case 'host':
          // Shows that the package compiles, and updates the header. Nothing uses the library.
          blood(undefined, 'cdylib', join(temporary, 'host', `lib${config.prefix}.so`))
          break
        case 'android':
          blood('android-arm64', 'cdylib', inRoot(files.androidLibrary))
          break
        case 'ios': {
          const slices = [['ios-arm64', 'device'], ['ios-sim-arm64', 'simulator']] as const
          const libraries = slices.map(([slice, directory]) => {
            const library = join(temporary, directory, `lib${config.prefix}.a`)
            blood(slice, 'staticlib', library)
            return library
          })
          // Into another directory, so that the previous one is still there if this fails.
          const built = join(temporary, basename(files.xcframework))
          const inputs = libraries.flatMap((library) => ['-library', library])
          runTool('xcodebuild', ['-create-xcframework', ...inputs, '-output', built], root, machine)
          if (!existsSync(built)) throw new UserError('xcodebuild did not write an xcframework; see its output above')
          replaceDirectory(built, root, files.xcframework)
        }
      }
    }
  } finally {
    rmSync(temporary, { recursive: true })
  }
}
