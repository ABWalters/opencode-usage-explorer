import { describe, expect, test } from "bun:test"
import { estimateApiCost } from "../src/model/api-pricing.ts"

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
