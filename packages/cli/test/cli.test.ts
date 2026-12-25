import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { FIXTURES, GOLDEN, PACKAGE, tempDir } from './helpers.ts'

const CLI = join(PACKAGE, 'dist/cli.js')
const FILES = [
  'blood/exports.blood', 'src/specs/Hello.nitro.ts', 'src/index.ts', 'src/codec.ts', 'nitro.json',
  'cpp/HybridHello.hpp', 'cpp/HybridHello.cpp', 'cpp/BloodBridge.hpp',
]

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

/** A directory with a `blood` command that runs `script`. */
function fakeBlood(t: TestContext, script: string): string {
  const dir = tempDir(t)
  writeFileSync(join(dir, 'blood'), `#!/bin/sh\n${script}\n`)
  chmodSync(join(dir, 'blood'), 0o755)
  return `${dir}:/usr/bin:/bin`
}

test('--help and usage errors', (t) => {
  const dir = tempDir(t)
  const help = run(dir, ['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /^Usage: blood-rn/)
  for (const [args, message] of [
    [[], 'missing command'],
    [['build'], 'unknown command "build"'],
    [['generate', '--nope'], "Unknown option '--nope'"],
    [['generate', 'x'], 'unexpected argument "x"'],
    [['extract', '--check'], '--out and --check only work with generate'],
  ] as const) {
    const result = run(dir, [...args])
    assert.equal(result.status, 2, result.stderr)
    assert.ok(result.stderr.startsWith(`blood-rn: ${message}`), result.stderr)
  }
})

test('extract, generate, --check', (t) => {
  const dir = project(t)
  const path = fakeBlood(t, `[ "$*" = "run . -- --rn-interface" ] && [ "$(basename "$PWD")" = blood ] || exit 9\ncat '${join(FIXTURES, 'interface.json')}'`)

  const extracted = run(dir, ['extract'], path)
  assert.deepEqual(extracted, { status: 0, stdout: 'wrote interface.json\n', stderr: '' })

  const before = run(dir, ['generate', '--check'])
  assert.equal(before.status, 1)
  assert.match(before.stderr, /^missing: blood\/exports\.blood\n/)

  assert.equal(run(dir, ['generate']).stdout, FILES.map((f) => `wrote ${f}\n`).join(''))
  for (const file of FILES) {
    assert.equal(readFileSync(join(dir, file), 'utf8'), readFileSync(join(GOLDEN, file), 'utf8'), file)
  }

  const modified = statSync(join(dir, 'src/index.ts')).mtimeMs
  assert.equal(run(dir, ['generate']).stdout, FILES.map((f) => `unchanged ${f}\n`).join(''))
  assert.equal(statSync(join(dir, 'src/index.ts')).mtimeMs, modified)
  assert.deepEqual(run(dir, ['generate', '--check']), { status: 0, stdout: '', stderr: '' })

  writeFileSync(join(dir, 'src/index.ts'), '// edited\n')
  rmSync(join(dir, 'nitro.json'))
  const stale = run(dir, ['generate', '--check'])
  assert.equal(stale.status, 1)
  assert.equal(
    stale.stderr,
    'out of date: src/index.ts\nmissing: nitro.json\nRun `blood-rn generate` to update.\n',
  )
  assert.equal(readFileSync(join(dir, 'src/index.ts'), 'utf8'), '// edited\n')
})

test('generate: explicit paths', (t) => {
  const dir = tempDir(t)
  const args = ['--config', join(FIXTURES, 'blood-rn.json'), '--interface', join(FIXTURES, 'interface.json')]
  const result = run(dir, ['generate', ...args, '--out', 'out'])
  assert.equal(result.stdout, FILES.map((f) => `wrote out/${f}\n`).join(''))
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
  writeFileSync(join(dir, 'interface.json'), 'previous')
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
  const broken = fakeBlood(t, 'exit 1')
  assert.doesNotMatch(run(dir, ['extract'], broken).stderr, /out of date/)
  writeFileSync(join(dir, 'blood/exports.blood'), '')
  assert.match(run(dir, ['extract'], broken).stderr, /\nIf the errors are in blood\/exports\.blood, it is out of date/)

  rmSync(join(dir, 'blood'), { recursive: true })
  assert.match(run(dir, ['extract']).stderr, /^blood-rn: bloodDir blood does not exist/)
  assert.equal(readFileSync(join(dir, 'interface.json'), 'utf8'), 'previous')
})
