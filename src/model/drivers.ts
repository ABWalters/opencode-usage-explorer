import type { Driver } from "../wire/session.ts"
import type { ModelInfo, Rate } from "../wire/shared.ts"
import type { Row } from "./dataset.ts"

type Tokens = Record<Driver["key"], number>

/** Relative price of each token type when a model has no listed rate. */
const FALLBACK: Rate = [1, 5, 0.1, 1.25]

/**
 * Driver costs are tokens × the model's listed rate, scaled so they add up to the recorded cost;
 * without a rate the usual price ratios stand in. Returns the drivers largest first, and the
 * tokens of each type.
 */
export function driversOf(
  rows: Array<Row>,
  models: Array<ModelInfo>,
  cost: number,
): { drivers: Array<Driver>; tokens: Tokens } {
  const tokens: Tokens = { output: 0, cacheWrite: 0, cacheRead: 0, input: 0 }
  const weighted: Tokens = { output: 0, cacheWrite: 0, cacheRead: 0, input: 0 }
  for (const r of rows) {
    const rate = models[r.m]?.rate ?? FALLBACK
    const out = r.output + r.reasoning
    tokens.output += out
    tokens.cacheWrite += r.cacheWrite
    tokens.cacheRead += r.cacheRead
    tokens.input += r.input
    weighted.output += out * rate[1]
    weighted.cacheWrite += r.cacheWrite * rate[3]
    weighted.cacheRead += r.cacheRead * rate[2]
    weighted.input += r.input * rate[0]
  }
  const weightTotal = weighted.output + weighted.cacheWrite + weighted.cacheRead + weighted.input
  const scale = weightTotal > 0 ? cost / weightTotal : 0
  const label: Record<Driver["key"], string> = {
    output: "Output",
    cacheWrite: "Cache write",
    cacheRead: "Cache read",
    input: "Input",
  }
  const keys: Array<Driver["key"]> = ["output", "cacheWrite", "cacheRead", "input"]
  const drivers = keys
    .map((key) => ({ key, label: label[key], tokens: tokens[key], cost: weighted[key] * scale }))
    .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)
  return { drivers, tokens }
}
