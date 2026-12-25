import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { MARKER } from '../src/emit/header.ts'
import { RN_FILES } from '../src/runtime.ts'
import { FIXTURES, goldenFile, OLD_INTERFACE, PACKAGE, tempDir } from './helpers.ts'

const CLI = join(PACKAGE, 'dist/cli.js')
/** Not committed, so the golden files do not have it. */
const RUNTIME = ['blood/.blood-rn/.gitignore', ...RN_FILES.map((file) => `blood/.blood-rn/rn/${file}`)]
const RN_SOURCE = join(PACKAGE, '../../blood/rn')
/** What Blood needs before it can run the package. */
const BLOOD_FILES = ['blood/package.blood', 'blood/workspace.blood', ...RUNTIME]
const FILES = [
  'blood/exports.blood', 'src/specs/Hello.nitro.ts', 'src/index.ts', 'src/codec.ts', 'nitro.json',
  'cpp/HybridHello.hpp', 'cpp/HybridHello.cpp', 'cpp/BloodBridge.hpp',
  'package.json', 'tsconfig.json', '.gitignore', 'react-native.config.js', 'app.plugin.js',
  'BloodHello.podspec', 'ios/Bridge.h',
  'android/CMakeLists.txt', 'android/build.gradle', 'android/fix-prefab.gradle', 'android/gradle.properties',
  'android/src/main/AndroidManifest.xml', 'android/src/main/cpp/cpp-adapter.cpp',
  'android/src/main/java/com/margelo/nitro/bloodhello/BloodHelloPackage.kt',
  ...BLOOD_FILES,
]
const lines = (verb: string, files: string[]): string => files.map((file) => `${verb} ${file}\n`).join('')
/** Prints the interface of the hello module, if it is called as `extract` should. */
const PRINT_INTERFACE =
  `[ "$*" = "run . -- --rn-interface" ] && [ "$(basename "$PWD")" = blood ] || exit 9\ncat '${join(FIXTURES, 'interface.json')}'`

function run(cwd: string, args: string[], path?: string) {
  const env = path === undefined ? process.env : { ...process.env, PATH: path }
  const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env })
  return { status, stdout, stderr }
}

/** A temporary project: the hello configuration and an empty Blood directory. */
function project(t: TestContext): string {
  const dir = tempDir(t)
  cpSync(join(FIXTURES, 'blood-rn.json'), join(dir, 'blood-rn.json'))
  mkdirSync(join(dir, 'blood'))
  return dir
}

/** A PATH with a `blood` command that runs `script`, and the clang that Blood needs on Linux. */
function fakeBlood(t: TestContext, script: string): string {
  const dir = tempDir(t)
  for (const [name, content] of [['blood', script], ['clang-16', '']] as const) {
    writeFileSync(join(dir, name), `#!/bin/sh\n${content}\n`)
    chmodSync(join(dir, name), 0o755)
  }
  return `${dir}:/usr/bin:/bin`
}

test('--help and usage errors', (t) => {
  const dir = tempDir(t)
  const help = run(dir, ['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /^Usage: blood-rn/)
  for (const [args, message] of [
    [[], 'missing command'],
    [['bild'], 'unknown command "bild"'],
    [['constructor'], 'unknown command "constructor"'],
    [['generate', '--nope'], "Unknown option '--nope'"],
    [['generate', 'x'], 'unexpected argument "x"'],
    [['extract', '--check'], '--check does not work with extract'],
    [['all', '--out', 'x'], '--out does not work with all'],
    [['sync', '--check'], '--check does not work with sync'],
    [['generate', '--platform', 'ios'], '--platform does not work with generate'],
    [['build', '--platform', 'web'], 'unknown platform "web" (all, android, ios, host, none)'],
    [['init', 'a', 'b'], 'unexpected argument "b"'],
  ] as const) {
    const result = run(dir, [...args])
    assert.equal(result.status, 2, result.stderr)
    assert.ok(result.stderr.startsWith(`blood-rn: ${message}`), result.stderr)
  }
})

test('extract, generate, --check', (t) => {
  const dir = project(t)
  const path = fakeBlood(t, PRINT_INTERFACE)

  const extracted = run(dir, ['extract'], path)
  assert.deepEqual(extracted, { status: 0, stdout: lines('wrote', [...BLOOD_FILES, 'interface.json']), stderr: '' })
  for (const file of RN_FILES) {
    assert.equal(readFileSync(join(dir, 'blood/.blood-rn/rn', file), 'utf8'), readFileSync(join(RN_SOURCE, file), 'utf8'), file)
  }

  const before = run(dir, ['generate', '--check'])
  assert.equal(before.status, 1)
  assert.match(before.stderr, /^missing: blood\/exports\.blood\n/)

  const expected = FILES.map((file) => `${BLOOD_FILES.includes(file) ? 'unchanged' : 'wrote'} ${file}\n`).join('')
  assert.deepEqual(run(dir, ['generate']), { status: 0, stdout: expected, stderr: '' })
  for (const file of FILES) {
    if (RUNTIME.includes(file)) continue
    assert.equal(readFileSync(join(dir, file), 'utf8'), readFileSync(goldenFile(file), 'utf8'), file)
  }

  const modified = statSync(join(dir, 'src/index.ts')).mtimeMs
  assert.equal(run(dir, ['generate']).stdout, lines('unchanged', FILES))
  assert.equal(statSync(join(dir, 'src/index.ts')).mtimeMs, modified)
  assert.deepEqual(run(dir, ['generate', '--check']), { status: 0, stdout: '', stderr: '' })

  const edited = `// ${MARKER}\n// edited\n`
  writeFileSync(join(dir, 'src/index.ts'), edited)
  rmSync(join(dir, 'nitro.json'))
  const stale = run(dir, ['generate', '--check'])
  assert.equal(stale.status, 1)
  assert.equal(
    stale.stderr,
    'out of date: src/index.ts\nmissing: nitro.json\nRun `blood-rn generate` to update.\n',
  )
  assert.equal(readFileSync(join(dir, 'src/index.ts'), 'utf8'), edited)
})

test('the copy of rn has every source file of blood/rn', () => {
  const sources = readdirSync(RN_SOURCE).filter((name) => /^\w+\.(blood|c|h)$/.test(name) && !name.endsWith('_tests.blood'))
  assert.deepEqual(sources.sort(), [...RN_FILES].sort())
})

test('sync, and the copy of rn in the other commands', (t) => {
  const dir = project(t)
  // Needs neither Blood nor an interface.
  const empty = join(dir, 'empty')
  mkdirSync(empty)
  assert.deepEqual(run(dir, ['sync'], empty), { status: 0, stdout: lines('wrote', BLOOD_FILES), stderr: '' })
  assert.equal(run(dir, ['sync'], empty).stdout, lines('unchanged', BLOOD_FILES))
  // Git ignores the copy without the .gitignore of the module.
  spawnSync('git', ['init', '-q'], { cwd: dir })
  const { stdout: status } = spawnSync('git', ['status', '--porcelain', '-uall', '--', 'blood'], { cwd: dir, encoding: 'utf8' })
  assert.deepEqual(status.trimEnd().split('\n'), ['?? blood/package.blood', '?? blood/workspace.blood'])

  cpSync(join(FIXTURES, 'interface.json'), join(dir, 'interface.json'))
  assert.equal(run(dir, ['generate']).status, 0)
  const module = join(dir, 'blood/.blood-rn/rn/module.blood')
  writeFileSync(module, '// edited\n')
  // Blood would compile this one too.
  writeFileSync(join(dir, 'blood/.blood-rn/rn/old.blood'), '')
  assert.deepEqual(run(dir, ['generate', '--check']), {
    status: 1, stdout: '',
    stderr: 'out of date: blood/.blood-rn/rn/module.blood\nleft over: blood/.blood-rn/rn/old.blood\nRun `blood-rn generate` to update.\n',
  })
  const updated = run(dir, ['build', '--platform', 'host'], fakeBlood(t, `grep -q 'namespace rn' .blood-rn/rn/module.blood || exit 7`))
  assert.equal(updated.status, 0, updated.stderr)
  assert.match(updated.stdout, /^wrote blood\/\.blood-rn\/rn\/module\.blood\n(unchanged .*\n)*removed blood\/\.blood-rn\/rn\/old\.blood\n/m)
  assert.equal(run(dir, ['generate', '--check']).status, 0)

  // A fresh clone has no copy, which is not a difference.
  rmSync(join(dir, 'blood/.blood-rn'), { recursive: true })
  assert.deepEqual(run(dir, ['generate', '--check']), { status: 0, stdout: '', stderr: '' })
  assert.equal(run(dir, ['generate']).stdout, FILES.map((file) => `${RUNTIME.includes(file) ? 'wrote' : 'unchanged'} ${file}\n`).join(''))

  const config = JSON.parse(readFileSync(join(dir, 'blood-rn.json'), 'utf8')) as object
  writeFileSync(join(dir, 'blood-rn.json'), JSON.stringify({ ...config, handWritten: ['blood/package.blood'] }))
  writeFileSync(join(dir, 'blood/package.blood'), '// mine')
  assert.equal(run(dir, ['sync']).status, 0)
  assert.equal(readFileSync(join(dir, 'blood/package.blood'), 'utf8'), '// mine')
  rmSync(join(dir, 'blood'), { recursive: true })
  assert.match(run(dir, ['sync']).stderr, /^blood-rn: bloodDir blood does not exist/)
})

test('generate: explicit paths', (t) => {
  const dir = tempDir(t)
  const args = ['--config', join(FIXTURES, 'blood-rn.json'), '--interface', join(FIXTURES, 'interface.json')]
  const result = run(dir, ['generate', ...args, '--out', 'out'])
  assert.equal(result.stdout, lines('wrote', FILES.map((file) => `out/${file}`)))
})

test('generate: files that someone else wrote', (t) => {
  const dir = project(t)
  cpSync(join(FIXTURES, 'interface.json'), join(dir, 'interface.json'))
  writeFileSync(join(dir, 'package.json'), '{}')
  mkdirSync(join(dir, 'android'))
  writeFileSync(join(dir, 'android/build.gradle'), '// mine')
  const refused = run(dir, ['generate'])
  assert.equal(refused.status, 1)
  assert.equal(
    refused.stderr,
    'blood-rn: these files exist and were not generated by blood-rn:\n  - package.json\n  - android/build.gradle\n' +
      'Delete them to have them generated, or add them to handWritten in blood-rn.json to keep them.\n',
  )
  assert.ok(!existsSync(join(dir, 'src')), 'nothing is written')

  const config = JSON.parse(readFileSync(join(dir, 'blood-rn.json'), 'utf8')) as object
  const configure = (handWritten: string[]): void =>
    writeFileSync(join(dir, 'blood-rn.json'), JSON.stringify({ ...config, handWritten }))
  configure(['package.json', 'android/build.gradle'])
  assert.equal(run(dir, ['generate']).stdout, lines('wrote', FILES.filter((f) => !['package.json', 'android/build.gradle'].includes(f))))
  assert.equal(readFileSync(join(dir, 'package.json'), 'utf8'), '{}')
  assert.equal(run(dir, ['generate', '--check']).status, 0)

  configure(['android/gradle.build'])
  assert.match(run(dir, ['generate']).stderr, /^blood-rn: handWritten lists android\/gradle\.build, which blood-rn does not generate/)
  rmSync(join(dir, 'package.json'))
  configure(['package.json'])
  assert.match(run(dir, ['generate', '--check']).stderr, /^blood-rn: handWritten lists package\.json, which does not exist/)
})

test('generate: never overwrites its inputs', (t) => {
  const dir = project(t)
  const config = JSON.parse(readFileSync(join(dir, 'blood-rn.json'), 'utf8')) as object
  const text = JSON.stringify({ ...config, outputs: { nitroJson: 'api.json' } })
  writeFileSync(join(dir, 'blood-rn.json'), text)
  cpSync(join(FIXTURES, 'interface.json'), join(dir, 'api.json'))
  const args = ['generate', '--config', join(dir, 'blood-rn.json'), '--interface', 'api.json']
  const result = run(dir, args)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /\n  - outputs\.nitroJson: would overwrite the input file api\.json\n$/)
  assert.equal(readFileSync(join(dir, 'api.json'), 'utf8'), readFileSync(join(FIXTURES, 'interface.json'), 'utf8'))
  assert.equal(run(dir, [...args, '--out', 'out']).status, 0)
})

test('generate: input errors', (t) => {
  const dir = project(t)
  const noInterface = run(dir, ['generate'])
  assert.equal(noInterface.status, 1)
  assert.match(noInterface.stderr, /^blood-rn: cannot read interface\.json: ENOENT/)

  writeFileSync(join(dir, 'interface.json'), '{')
  assert.match(run(dir, ['generate']).stderr, /^blood-rn: interface\.json is not valid JSON/)

  writeFileSync(join(dir, 'interface.json'), '{ "version": 3 }')
  assert.match(run(dir, ['generate']).stderr, /^blood-rn: interface\.json is invalid:\n  - version: expected 1 or 2, got 3\n$/)
})

test('extract: errors, which leave interface.json alone', (t) => {
  const dir = project(t)
  mkdirSync(join(dir, 'empty'))
  writeFileSync(join(dir, 'interface.json'), OLD_INTERFACE)
  for (const [path, message] of [
    [join(dir, 'empty'), '`blood` was not found on PATH'],
    [fakeBlood(t, 'echo "type error" >&2; exit 3'), '`blood run . -- --rn-interface` in blood failed with exit code 3\ntype error'],
    [fakeBlood(t, 'exit 0'), '`blood run . -- --rn-interface` printed nothing'],
    [fakeBlood(t, 'echo hello'), 'the output of `blood run . -- --rn-interface` is not valid JSON'],
    [fakeBlood(t, 'echo "{}"'), 'the output of `blood run . -- --rn-interface` is invalid:'],
  ] as const) {
    const result = run(dir, ['extract'], path)
    assert.equal(result.status, 1)
    assert.ok(result.stderr.startsWith(`blood-rn: ${message}`), result.stderr)
  }
  // The old exports may call an operation that is gone, so Blood must not see them.
  const old = `// ${MARKER}\nold`
  writeFileSync(join(dir, 'blood/exports.blood'), old)
  const noExports = '[ ! -e exports.blood ] || exit 8'
  assert.match(run(dir, ['extract'], fakeBlood(t, `${noExports}\nexit 7`)).stderr, /failed with exit code 7/)
  assert.equal(readFileSync(join(dir, 'blood/exports.blood'), 'utf8'), old)

  rmSync(join(dir, 'blood'), { recursive: true })
  assert.match(run(dir, ['extract'], fakeBlood(t, '')).stderr, /^blood-rn: bloodDir blood does not exist/)
  assert.equal(readFileSync(join(dir, 'interface.json'), 'utf8'), OLD_INTERFACE)
})

test('extract never moves an exports.blood that the author took over (handWritten), even with the marker', (t) => {
  const dir = project(t)
  const config = JSON.parse(readFileSync(join(dir, 'blood-rn.json'), 'utf8'))
  config.handWritten = ['blood/exports.blood']
  writeFileSync(join(dir, 'blood-rn.json'), JSON.stringify(config))
  const mine = `// ${MARKER}\nmy own edits`
  writeFileSync(join(dir, 'blood/exports.blood'), mine)
  // the fake blood fails if the file is gone while it runs
  const result = run(dir, ['extract'], fakeBlood(t, `[ -e exports.blood ] || exit 8\n${PRINT_INTERFACE}`))
  assert.equal(result.status, 0, result.stderr)
  assert.equal(readFileSync(join(dir, 'blood/exports.blood'), 'utf8'), mine)
})

test('--version prints the version of the package', (t) => {
  const dir = tempDir(t)
  const manifest = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')) as { version: string }
  const result = run(dir, ['--version'])
  assert.deepEqual(result, { status: 0, stdout: `blood-rn ${manifest.version}\n`, stderr: '' })
})
