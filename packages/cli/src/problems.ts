import { readFileSync } from 'node:fs'

/** A mistake the user can fix. The CLI prints its message without a stack trace. */
export class UserError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UserError'
  }
}

export type JsonObject = Record<string, unknown>

/** Collects every problem of one input file, so that all of them are reported at once. */
export class Problems {
  readonly #source: string
  readonly #messages: string[] = []

  constructor(source: string) {
    this.#source = source
  }

  add(where: string, message: string): void {
    this.#messages.push(where === '' ? message : `${where}: ${message}`)
  }

  /** `value` as an object with only `allowed` keys, or undefined (reported). */
  object(where: string, value: unknown, allowed: readonly string[]): JsonObject | undefined {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      this.add(where, `expected an object, got ${show(value)}`)
      return undefined
    }
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) {
        this.add(where, `unknown key "${key}" (allowed: ${allowed.join(', ')})`)
      }
    }
    return value as JsonObject
  }

  /** `value` as a string matching `pattern`, or undefined (reported). */
  string(where: string, value: unknown, pattern: RegExp, expected: string): string | undefined {
    if (value === undefined) {
      this.add(where, `missing, expected ${expected}`)
    } else if (typeof value !== 'string' || !pattern.test(value)) {
      this.add(where, `expected ${expected}, got ${show(value)}`)
    } else {
      return value
    }
    return undefined
  }

  throwIfAny(): void {
    if (this.#messages.length === 0) return
    throw new UserError(`${this.#source} is invalid:\n${this.#messages.map((m) => `  - ${m}`).join('\n')}`)
  }
}

export function show(value: unknown): string {
  return value === undefined ? 'nothing' : JSON.stringify(value)
}

export function parseJson(text: string, source: string): unknown {
  try {
    return JSON.parse(text)
  } catch (e) {
    throw new UserError(`${source} is not valid JSON: ${(e as Error).message}`)
  }
}

export function readJson(path: string): unknown {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (e) {
    throw new UserError(`cannot read ${path}: ${(e as Error).message}`)
  }
  return parseJson(text, path)
}
