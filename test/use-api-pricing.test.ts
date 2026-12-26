import { describe, expect, test } from "bun:test"
import { createPricingGeneration, pricingKeyTag } from "../src/gui/state/use-api-pricing.ts"

describe("API pricing request generations", () => {
  test("invalidates the same semantic window after a totals refresh", () => {
    const request = {
      scope: "range" as const,
      window: { from: 100, to: 200 },
    }
    const first = pricingKeyTag({ server: "local", request, revision: 1 })
    const stable = pricingKeyTag({ server: "local", request: { ...request }, revision: 1 })
    const refreshed = pricingKeyTag({ server: "local", request, revision: 2 })
    expect(stable).toBe(first)
    expect(refreshed).not.toBe(first)
  })

  test("rejects prior A successes and failures after A → B → A", () => {
    const generation = createPricingGeneration()
    const firstA = generation.advance()
    const requestB = generation.advance()
    const finalA = generation.advance()

    expect(generation.matches(firstA, "A", "A")).toBe(false)
    expect(generation.matches(requestB, "B", "A")).toBe(false)
    expect(generation.matches(finalA, "A", "A")).toBe(true)

    generation.cancel()
    expect(generation.matches(finalA, "A", "A")).toBe(false)
  })
})
