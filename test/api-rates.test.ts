import { describe, expect, test } from "bun:test"
import { estimateApiCost } from "../src/model/api-pricing.ts"
import { readApiRates } from "../src/server/api-rates.ts"
import { priceAsProviders } from "../src/server/db/api-pricing-read.ts"

type Asked = { provider: string; ids: Array<string> }

/** A synthetic catalogue per provider that records which provider and IDs were asked for. */
function catalogs(asked: Array<Asked>, available: Record<string, boolean> = {}) {
  return (provider: string) => ({
    get: async (selection: Array<string>) => {
      asked.push({ provider, ids: [...selection] })
      return {
        selection,
        models: { [`${provider}-model`]: { text: { input: { price: 1 } } } },
        stale: false,
        fetchedAt: 1000,
        available: available[provider] ?? true,
      }
    },
  })
}

describe("api rates: each model's list rates come from its own provider", () => {
  // covers: usage.cli-price-as
  test("an Anthropic target is read from the Anthropic shard, OpenAI models from OpenAI's", async () => {
    const asked: Array<Asked> = []
    const rates = await readApiRates(
      catalogs(asked),
      ["gpt-x", "claude-y"],
      priceAsProviders(["claude-agent/a=anthropic/claude-y"]),
    )
    expect(asked).toEqual([
      { provider: "openai", ids: ["gpt-x"] },
      { provider: "anthropic", ids: ["claude-y"] },
    ])
    expect(rates.available).toBe(true)
    expect(Object.keys(rates.models).sort()).toEqual(["anthropic-model", "openai-model"])
  })

  // covers: usage.cli-price-as
  test("a provider no model needs is never asked, and a fast id reads its base rates", async () => {
    const asked: Array<Asked> = []
    await readApiRates(catalogs(asked), ["gpt-x-fast"], new Map())
    expect(asked).toEqual([{ provider: "openai", ids: ["gpt-x"] }])
  })

  // covers: usage.cli-price-as
  test("the rates are unavailable when any provider asked cannot supply them", async () => {
    const asked: Array<Asked> = []
    const rates = await readApiRates(
      catalogs(asked, { anthropic: false }),
      ["gpt-x", "claude-y"],
      priceAsProviders(["claude-agent/a=anthropic/claude-y"]),
    )
    expect(rates.available).toBe(false)
  })

  // covers: usage.cli-price-as
  test("a target's provider is read from its name; a pair without a model is ignored", () => {
    expect(
      priceAsProviders([
        "claude-agent/a=anthropic/claude-y",
        "openai/b=openai/c",
        "claude-agent/d=anthropic",
        "claude-agent/e",
      ]),
    ).toEqual(
      new Map([
        ["claude-y", "anthropic"],
        ["c", "openai"],
      ]),
    )
  })
})

describe("api rates: an Anthropic cache write uses its 5-minute rate", () => {
  // covers: usage.cli-price-as
  test("a write rate per lifetime prices at the 5-minute rate, as the default lifetime", () => {
    const tokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 1000 }
    const perLifetime = {
      text: {
        input: { price: 1, cache: { read: 0.1, write: { "5m": 1.25, "1h": 2 } } },
        output: { price: 5 },
      },
    }
    const fiveMinutesOnly = {
      text: {
        input: { price: 1, cache: { read: 0.1, write: { "5m": 1.25 } } },
        output: { price: 5 },
      },
    }
    expect(estimateApiCost(tokens, perLifetime)).toBeDefined()
    expect(estimateApiCost(tokens, perLifetime)).toBe(estimateApiCost(tokens, fiveMinutesOnly))
  })
})
