import { isRecord } from "../shared/record.ts"

export type PricingObject = Record<string, unknown>

export type TokenUsage = {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

const numeric = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined

type SideRates = { price?: number; cacheRead?: number; cacheWrite?: number }

type ContextOverride = { threshold: number; rates: PricingObject }

function contextOverride(value: unknown): ContextOverride | undefined {
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => !["when", "price", "cache"].includes(key)) ||
    !isRecord(value.when)
  ) {
    return undefined
  }
  const when = value.when
  if (Object.keys(when).length !== 1 || !isRecord(when.context)) {
    return undefined
  }
  const context = when.context
  const threshold = numeric(context.gt)
  return Object.keys(context).length === 1 && threshold !== undefined && threshold > 0
    ? { threshold, rates: value }
    : undefined
}

function ratesFor(side: unknown, cache: boolean, context: number, writesUsed: boolean) {
  if (!isRecord(side) || side.unit !== undefined) {
    return undefined
  }
  let selected = side
  const overrides = side.overrides
  if (overrides !== undefined) {
    if (!Array.isArray(overrides)) {
      return undefined
    }
    const parsed = overrides.map(contextOverride)
    if (parsed.some((item) => !item)) {
      return undefined
    }
    const valid = parsed as Array<ContextOverride>
    const thresholds = new Set(valid.map((item) => item.threshold))
    if (thresholds.size !== valid.length) {
      return undefined
    }
    const matching = valid
      .filter((item) => context > item.threshold)
      .sort((a, b) => b.threshold - a.threshold)[0]
    if (matching) {
      selected = matching.rates
    }
  }

  const price = numeric(selected.price)
  let cacheRead: number | undefined
  let cacheWrite: number | undefined
  if (cache) {
    const cacheRates = selected.cache
    if (cacheRates !== undefined) {
      if (!isRecord(cacheRates)) {
        return undefined
      }
      cacheRead = numeric(cacheRates.read)
      const writes = cacheRates.write
      if (writesUsed && writes !== undefined) {
        if (!isRecord(writes)) {
          return undefined
        }
        const values = Object.values(writes).map(numeric)
        if (values.some((value) => value === undefined)) {
          return undefined
        }
        const unique = new Set(values)
        if (unique.size > 1) {
          return undefined
        }
        cacheWrite = values[0]
      }
    }
  }
  return { price, cacheRead, cacheWrite }
}

/** Prices one message at standard global, non-batch text rates, or refuses ambiguity. */
export function estimateApiCost(tokens: TokenUsage, pricing: PricingObject | null | undefined) {
  if (!pricing || !isRecord(pricing.text) || !isRecord(pricing.text.input)) {
    return undefined
  }
  const context = tokens.input + tokens.cacheRead + tokens.cacheWrite
  const input = ratesFor(pricing.text.input, true, context, tokens.cacheWrite > 0)
  const output = ratesFor(pricing.text.output, false, context, false)
  if (!input || !output) {
    return undefined
  }
  if (tokens.input > 0 && input.price === undefined) {
    return undefined
  }
  if (tokens.cacheRead > 0 && input.cacheRead === undefined) {
    return undefined
  }
  if (tokens.cacheWrite > 0 && input.cacheWrite === undefined) {
    return undefined
  }
  const outputTokens = tokens.output + tokens.reasoning
  if (outputTokens > 0 && output.price === undefined) {
    return undefined
  }
  const amount =
    tokens.input * (input.price ?? 0) +
    tokens.cacheRead * (input.cacheRead ?? 0) +
    tokens.cacheWrite * (input.cacheWrite ?? 0) +
    outputTokens * (output.price ?? 0)
  return amount / 1_000_000
}
