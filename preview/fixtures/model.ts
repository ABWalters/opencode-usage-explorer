import type { ModelInfo, Rate, UnitInfo } from "../../src/types.ts"

/** Time units in ms, as the fixture generator spaces messages. */
export const S = 1000
export const MIN = 60 * S
export const H = 60 * MIN

export type Catalog = ModelInfo & {
  /** Whether the model reports reasoning tokens. */
  reasoning: boolean
  /** USD per million tokens used to price the fake usage: input, output, cache read, cache write. */
  price: Rate
}

/** Models in fixture order. `rate` is set only on some, as OpenCode's model API lists it for some models. */
export const CATALOG: Catalog[] = [
  {
    key: "anthropic/claude-opus-5-5",
    provider: "anthropic",
    id: "claude-opus-5-5",
    reasoning: true,
    price: [5, 25, 0.5, 6.25],
    rate: [5, 25, 0.5, 6.25],
  },
  {
    key: "anthropic/claude-sonnet-5-5",
    provider: "anthropic",
    id: "claude-sonnet-5-5",
    reasoning: true,
    price: [3, 15, 0.3, 3.75],
    rate: [3, 15, 0.3, 3.75],
  },
  {
    key: "openai/gpt-6.1-sol",
    provider: "openai",
    id: "gpt-6.1-sol",
    reasoning: true,
    price: [2.5, 12, 0.25, 0],
  },
  {
    key: "google/gemini-4-flash",
    provider: "google",
    id: "gemini-4-flash",
    reasoning: false,
    price: [0.3, 2.5, 0.03, 0.375],
  },
]

export const catalogIndex = (key: string) => CATALOG.findIndex((c) => c.key === key)

/** A message, with `k` an index into `CATALOG` and `u` an index into the session's units. */
export type StoredRow = {
  k: number
  u: number
  t: number
  e: number
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
}

/** One root session and its subagent tree. */
export type StoredSession = {
  id: string
  tools: Record<string, number>
  compactions: number
  /** Index 0 is the root; units are ordered so a parent always precedes its children. */
  units: UnitInfo[]
  rows: StoredRow[]
}

export type Fixture = { now: number; sessions: StoredSession[] }
