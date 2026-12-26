import { describe, expect, test } from "bun:test"
import { catalogIdOf, estimateApiCost, fastFactor, priceBasisOf } from "../src/model/api-pricing.ts"

const tokens = {
  input: 1_000_000,
  output: 100_000,
  reasoning: 100_000,
  cacheRead: 0,
  cacheWrite: 0,
}

const officialRates = {
  "gpt-6.2-sol": {
    input: {
      price: 2,
      cache: { read: 0.1, write: { "30m": 2.5, "12h": 5 } },
      overrides: [
        {
          when: { context: { gt: 272_000 } },
          price: 4,
          cache: { read: 0.2, write: { "30m": 5, "12h": 10 } },
        },
      ],
    },
    output: {
      price: 10,
      overrides: [{ when: { context: { gt: 272_000 } }, price: 15 }],
    },
  },
  "gpt-6-luna": {
    input: {
      price: 0.1,
      cache: { read: 0.01, write: { "30m": 0.125, "12h": 0.25 } },
      overrides: [
        {
          when: { context: { gt: 272_000 } },
          price: 0.2,
          cache: { read: 0.02, write: { "30m": 0.25, "12h": 0.5 } },
        },
      ],
    },
    output: {
      price: 0.5,
      overrides: [{ when: { context: { gt: 272_000 } }, price: 0.75 }],
    },
  },
  "gpt-6.2-astra": {
    input: {
      price: 8,
      cache: { read: 0.4, write: { "30m": 10, "12h": 20 } },
      overrides: [
        {
          when: { context: { gt: 272_000 } },
          price: 16,
          cache: { read: 0.8, write: { "30m": 20, "12h": 40 } },
        },
      ],
    },
    output: {
      price: 40,
      overrides: [{ when: { context: { gt: 272_000 } }, price: 60 }],
    },
  },
}

describe("API price estimates", () => {
  test("prices standard text rates without changing recorded usage", () => {
    expect(
      estimateApiCost(tokens, {
        text: { input: { price: 2 }, output: { price: 10 } },
      }),
    ).toBe(4)
  })

  test("uses each exact context.gt threshold from the rate data", () => {
    const pricing = {
      text: {
        input: {
          price: 1,
          cache: { read: 0.5 },
          overrides: [
            {
              when: { context: { gt: 50_000 } },
              price: 3,
              cache: { read: 2 },
            },
            { when: { context: { gt: 100_000 } }, price: 5, cache: { read: 4 } },
          ],
        },
        output: { price: 0 },
      },
    }
    expect(
      estimateApiCost(
        { input: 40_000, output: 0, reasoning: 0, cacheRead: 10_000, cacheWrite: 0 },
        pricing,
      ),
    ).toBe(0.045)
    expect(
      estimateApiCost(
        { input: 40_000, output: 0, reasoning: 0, cacheRead: 11_001, cacheWrite: 0 },
        pricing,
      ),
    ).toBe(0.142002)
    expect(
      estimateApiCost(
        { input: 90_000, output: 0, reasoning: 0, cacheRead: 11_001, cacheWrite: 0 },
        pricing,
      ),
    ).toBe(0.494004)
  })

  test("prices the official configured model rates and selects the context tier", () => {
    expect(
      estimateApiCost(
        { input: 100_000, output: 10_000, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        { text: officialRates["gpt-6.2-sol"] },
      ),
    ).toBe(0.3)
    expect(
      estimateApiCost(
        { input: 272_000, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        { text: officialRates["gpt-6.2-sol"] },
      ),
    ).toBe(0.544)
    expect(
      estimateApiCost(
        { input: 272_001, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        { text: officialRates["gpt-6.2-sol"] },
      ),
    ).toBe(1.088004)
    expect(
      estimateApiCost(
        { input: 272_000, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 1 },
        { text: officialRates["gpt-6.2-sol"] },
      ),
    ).toBeUndefined()
    expect(
      estimateApiCost(
        { input: 272_000, output: 0, reasoning: 0, cacheRead: 1, cacheWrite: 0 },
        { text: officialRates["gpt-6-luna"] },
      ),
    ).toBeCloseTo(0.05440002, 12)
    expect(
      estimateApiCost(
        { input: 272_000, output: 0, reasoning: 0, cacheRead: 1, cacheWrite: 0 },
        { text: officialRates["gpt-6.2-astra"] },
      ),
    ).toBe(4.3520008)
  })

  test("refuses unsupported contextual conditions and ambiguous nonzero writes", () => {
    expect(
      estimateApiCost(tokens, {
        text: {
          input: {
            price: 2,
            overrides: [{ when: { context: { gt: 1 }, region: "x" }, price: 3 }],
          },
          output: { price: 10 },
        },
      }),
    ).toBeUndefined()
    expect(
      estimateApiCost(tokens, {
        text: {
          input: {
            price: 2,
            overrides: [
              { when: { context: { gt: 272_000 } }, price: 3 },
              { when: { context: { gt: 272_000 } }, price: 4 },
            ],
          },
          output: { price: 10 },
        },
      }),
    ).toBeUndefined()
    expect(
      estimateApiCost(tokens, {
        text: {
          input: {
            price: 2,
            overrides: [{ when: { context: { gt: 0 } }, price: 3 }],
          },
          output: { price: 10 },
        },
      }),
    ).toBeUndefined()
    expect(
      estimateApiCost(tokens, {
        text: {
          input: {
            price: 2,
            overrides: [{ when: { context: { gte: 272_000 } }, price: 3 }],
          },
          output: { price: 10 },
        },
      }),
    ).toBeUndefined()
    expect(
      estimateApiCost(tokens, {
        text: {
          input: {
            price: 2,
            unit: "character",
          },
          output: { price: 10 },
        },
      }),
    ).toBeUndefined()
    expect(
      estimateApiCost(tokens, {
        text: {
          input: {
            price: 2,
            overrides: [
              {
                when: { context: { gt: 272_000 } },
                price: 3,
                multiplier: 2,
              },
            ],
          },
          output: { price: 10 },
        },
      }),
    ).toBeUndefined()
    expect(
      estimateApiCost(
        { ...tokens, cacheWrite: 1 },
        {
          text: {
            input: { price: 2, cache: { write: { "30m": 3, "12h": 4 } } },
            output: { price: 10 },
          },
        },
      ),
    ).toBeUndefined()
    expect(
      estimateApiCost(tokens, {
        text: {
          input: { price: 2, cache: { write: { "30m": 3, "12h": 4 } } },
          output: { price: 10 },
        },
      }),
    ).toBe(4)
  })
})

// models.dev lists the Fast (`priority`) factor per model; this is gpt-6-luna's entry, and its
// rates match OpenAI's Fast mode prices for that model.
const lunaFast = {
  text: officialRates["gpt-6-luna"],
  multipliers: [
    { when: { service_tier: { equals: "priority" } }, factor: { text: 2 } },
    { when: { service_tier: { equals: "flex" } }, factor: { text: 0.5 } },
    { when: { not: { region: { equals: "global" } } }, factor: { text: 1.1 } },
  ],
}

const fast = (tokens: Parameters<typeof estimateApiCost>[0]) => estimateApiCost(tokens, lunaFast, 2)

describe("Fast mode variants", () => {
  test("a -fast id is priced from its base id", () => {
    expect(catalogIdOf("gpt-6-luna-fast")).toBe("gpt-6-luna")
    expect(catalogIdOf("gpt-6-luna")).toBe("gpt-6-luna")
    expect(catalogIdOf("-fast")).toBe("-fast")
    expect(catalogIdOf("fast")).toBe("fast")
  })

  test("the Fast factor is the one priority multiplier on text", () => {
    expect(fastFactor(lunaFast)).toBe(2)
    expect(fastFactor({ text: officialRates["gpt-6-luna"] })).toBeUndefined()
    expect(
      fastFactor({
        multipliers: [{ when: { service_tier: { equals: "flex" } }, factor: { text: 0.5 } }],
      }),
    ).toBeUndefined()
    expect(
      fastFactor({
        multipliers: [
          { when: { service_tier: { equals: "priority" } }, factor: { text: 2 } },
          { when: { service_tier: { equals: "priority" } }, factor: { text: 3 } },
        ],
      }),
    ).toBeUndefined()
    expect(
      fastFactor({
        multipliers: [
          {
            when: { service_tier: { equals: "priority" }, date: { lt: "2027-03-01" } },
            factor: { text: 2 },
          },
        ],
      }),
    ).toBeUndefined()
    expect(
      fastFactor({
        multipliers: [{ when: { service_tier: { equals: "priority" } }, factor: { text: 0 } }],
      }),
    ).toBeUndefined()
  })

  test("base ids keep their rates, and -fast ids need the Fast factor", () => {
    expect(priceBasisOf("gpt-6-luna", lunaFast)).toEqual({ pricing: lunaFast, multiplier: 1 })
    expect(priceBasisOf("gpt-6-luna-fast", lunaFast)).toEqual({
      pricing: lunaFast,
      multiplier: 2,
    })
    expect(priceBasisOf("gpt-6-luna-fast", { text: officialRates["gpt-6-luna"] })).toEqual({
      pricing: null,
      multiplier: 1,
    })
    expect(priceBasisOf("gpt-6-luna-fast", undefined)).toEqual({ pricing: null, multiplier: 1 })
  })

  test("Fast amounts match OpenAI's Fast prices for gpt-6-luna", () => {
    // Short context (up to 272,000 input tokens): input $0.20, output $1.00 per 1M tokens.
    expect(
      fast({ input: 200_000, output: 1_000_000, reasoning: 0, cacheRead: 0, cacheWrite: 0 }),
    ).toBeCloseTo(1.04, 12)
    // Cached input $0.02 per 1M tokens in short context.
    expect(
      fast({ input: 0, output: 0, reasoning: 0, cacheRead: 100_000, cacheWrite: 0 }),
    ).toBeCloseTo(0.002, 12)
    // Its two cache-write TTLs differ, so a nonzero write is refused, as at base rates.
    expect(
      fast({ input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 100_000 }),
    ).toBeUndefined()
    // Long context (input above 272,000 tokens): input $0.40, output $1.50 per 1M tokens.
    expect(
      fast({ input: 272_001, output: 1_000_000, reasoning: 0, cacheRead: 0, cacheWrite: 0 }),
    ).toBeCloseTo(1.6088004, 12)
    // The long-context tier is chosen by the unscaled count, and cached input stays in it.
    expect(
      fast({ input: 272_000, output: 0, reasoning: 0, cacheRead: 1_000_000, cacheWrite: 0 }),
    ).toBeCloseTo(0.1488, 12)
  })

  test("without a Fast factor, a -fast variant stays unpriced", () => {
    expect(
      estimateApiCost(tokens, priceBasisOf("gpt-6-luna-fast", { text: lunaFast.text }).pricing),
    ).toBeUndefined()
  })
})
