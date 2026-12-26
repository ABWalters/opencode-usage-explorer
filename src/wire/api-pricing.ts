import * as z from "zod/mini"
import { AGENT_NAMES_MAX, list, num, str, withinWindow } from "./shared.ts"

/** Separate API-equivalent estimates; these never replace recorded cost. */
export const ApiPricing = z.object({
  /** Estimated USD for subscription messages with complete rates. */
  cost: num,
  priced: num,
  /** Subscription messages for which at least one required rate was unavailable. */
  unpriced: num,
  /** Eligible OpenAI messages whose credential route could not be classified. */
  unknownRoute: num,
})

export type ApiPricing = z.infer<typeof ApiPricing>
export const ApiPricingModelResult = z.object({
  key: str,
  cost: num,
  priced: num,
  unpriced: num,
  unknownRoute: num,
})
export type ApiPricingModelResult = z.infer<typeof ApiPricingModelResult>

const Window = z.object({ from: num, to: num }).check(withinWindow)
const Focus = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("model"), model: str }),
  z.object({ kind: z.literal("agent"), agent: str }),
  z.object({
    kind: z.literal("other"),
    namedModels: z.optional(list(str, 200)),
    namedAgents: z.optional(list(str, AGENT_NAMES_MAX)),
  }),
])

/** One independently requested estimate; range endpoints are inclusive. */
export const ApiPricingRequest = z.discriminatedUnion("scope", [
  z.object({
    scope: z.literal("range"),
    window: Window,
    focus: z.optional(Focus),
    models: z.optional(list(str, 200)),
    other: z.optional(z.boolean()),
  }),
  z.object({
    scope: z.literal("session"),
    rootId: str,
    window: z.optional(Window),
    focus: z.optional(Focus),
    models: z.optional(list(str, 200)),
    other: z.optional(z.boolean()),
  }),
])

export const ApiPricingResult = z.object({
  cost: num,
  priced: num,
  unpriced: num,
  unknownRoute: num,
  eligible: num,
  stale: z.boolean(),
  unavailable: z.optional(z.boolean()),
  fetchedAt: z.optional(num),
  models: z.optional(list(ApiPricingModelResult, 201)),
})

export type ApiPricingRequest = z.infer<typeof ApiPricingRequest>
export type ApiPricingResult = z.infer<typeof ApiPricingResult>
