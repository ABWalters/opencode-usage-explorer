import * as z from "zod/mini"
import type { Request } from "./types.ts"

/** USD per million tokens. */
const Rates = {
  input: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  output: z.number(),
}

/**
 * One model's rates, keyed `provider/id` in the file. `above` replaces them for a request whose
 * prompt is longer than `context` tokens.
 */
const ModelRates = z.object({
  ...Rates,
  above: z.optional(z.object({ context: z.number(), ...Rates })),
})

export const PriceFile = z.record(z.string(), ModelRates)
export type Prices = z.infer<typeof PriceFile>

export type Cost = { input: number; cacheRead: number; cacheWrite: number; output: number }

export const promptOf = (r: Pick<Request, "input" | "cacheRead" | "cacheWrite">) =>
  r.input + r.cacheRead + r.cacheWrite

const rateOf = (prices: Prices, request: Request) => {
  const model = prices[request.model]
  if (!model) {
    return undefined
  }
  return model.above && promptOf(request) > model.above.context ? model.above : model
}

/** The list-price cost of one request by token type, or undefined for a model with no rates. */
export function costOf(prices: Prices, request: Request): Cost | undefined {
  const rate = rateOf(prices, request)
  if (!rate) {
    return undefined
  }
  return {
    input: (request.input * rate.input) / 1e6,
    cacheRead: (request.cacheRead * rate.cacheRead) / 1e6,
    cacheWrite: (request.cacheWrite * rate.cacheWrite) / 1e6,
    output: ((request.output + request.reasoning) * rate.output) / 1e6,
  }
}

/** What re-sending `tokens` costs above reading them from the cache. */
export function missCostOf(prices: Prices, request: Request, tokens: number): number {
  const rate = rateOf(prices, request)
  if (!rate) {
    return 0
  }
  const paid = request.cacheWrite > 0 ? rate.cacheWrite : rate.input
  return (tokens * Math.max(0, paid - rate.cacheRead)) / 1e6
}
