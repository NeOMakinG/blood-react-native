// Writes the golden files: node test/update-golden.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseConfig } from '../src/config.ts'
import { generate } from '../src/generate.ts'
import { parseInterface } from '../src/interface.ts'
import { FIXTURES, goldenFile } from './helpers.ts'

const json = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'))
for (const { path, content } of generate(parseConfig(json('blood-rn.json')), parseInterface(json('interface.json')))) {
  mkdirSync(dirname(goldenFile(path)), { recursive: true })
  writeFileSync(goldenFile(path), content)
}
