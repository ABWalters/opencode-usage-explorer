import { isRecord } from "../shared/record.ts"

export type PricingObject = Record<string, unknown>

type TokenUsage = {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

const numeric = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined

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
    const valid = parsed.filter((item) => item !== undefined)
    if (valid.length !== parsed.length) {
      return undefined
    }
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
        // Anthropic lists a write rate per cache lifetime (`5m`, `1h`). OpenCode does not record
        // the lifetime of a write, so the 5-minute rate, the default, prices every write.
        const fiveMinutes = numeric(writes["5m"])
        if (fiveMinutes !== undefined) {
          cacheWrite = fiveMinutes
        } else {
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
  }
  return { price, cacheRead, cacheWrite }
}

const FAST_SUFFIX = "-fast"

/**
 * OpenCode records OpenAI Fast mode as a `-fast` suffix on the base model id. That mode is the
 * `priority` service tier, which OpenAI renamed Fast mode on 2026-07-30. The base id prices it.
 */
export function catalogIdOf(id: string): string {
  return id.endsWith(FAST_SUFFIX) && id.length > FAST_SUFFIX.length
    ? id.slice(0, -FAST_SUFFIX.length)
    : id
}

const isPriorityOnly = (when: unknown) =>
  isRecord(when) &&
  Object.keys(when).length === 1 &&
  isRecord(when.service_tier) &&
  Object.keys(when.service_tier).length === 1 &&
  when.service_tier.equals === "priority"

/**
 * The Fast mode factor for text rates: the single `priority` multiplier that models.dev lists for
 * the model. Undefined when the model lists none, or more than one, so the variant stays unpriced.
 */
export function fastFactor(pricing: PricingObject | null | undefined): number | undefined {
  const entries = pricing?.multipliers
  if (!Array.isArray(entries)) {
    return undefined
  }
  const factors: Array<unknown> = []
  for (const entry of entries) {
    if (isRecord(entry) && isPriorityOnly(entry.when)) {
      factors.push(entry.factor)
    }
  }
  const [only, ...rest] = factors
  if (rest.length > 0 || !isRecord(only)) {
    return undefined
  }
  const text = numeric(only.text)
  return text !== undefined && text > 0 ? text : undefined
}

/**
 * The pricing and multiplier for one recorded model id. A `-fast` id uses its base model's rates
 * times the Fast factor; without that factor it has no pricing.
 */
export function priceBasisOf(
  id: string,
  catalogPricing: PricingObject | null | undefined,
): { pricing: PricingObject | null; multiplier: number } {
  if (catalogIdOf(id) === id) {
    return { pricing: catalogPricing ?? null, multiplier: 1 }
  }
  const factor = fastFactor(catalogPricing)
  return factor === undefined
    ? { pricing: null, multiplier: 1 }
    : { pricing: catalogPricing ?? null, multiplier: factor }
}

/**
 * Prices one message at standard global, non-batch text rates, or refuses ambiguity. A Fast mode
 * multiplier scales the whole amount: it applies to every text rate, so overrides and cache rates
 * scale with the base rate, and the long-context tier is still chosen by the unscaled input count.
 */
export function estimateApiCost(
  tokens: TokenUsage,
  pricing: PricingObject | null | undefined,
  multiplier = 1,
) {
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
  return (amount / 1_000_000) * multiplier
}
