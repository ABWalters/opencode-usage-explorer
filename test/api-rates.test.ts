import { describe, expect, test } from "bun:test"
import { estimateApiCost } from "../src/model/api-pricing.ts"
import { readApiRates } from "../src/server/api-rates.ts"
import { priceAsMap } from "../src/server/db/api-pricing-read.ts"

type Asked = { provider: string; ids: Array<string> }
type Options = { unavailable?: Array<string>; missing?: Array<string> }

/**
 * A synthetic catalogue per provider. It records the provider and IDs asked for, and prices each
 * model by provider so the same model name on two providers gets different rates.
 */
function catalogs(asked: Array<Asked>, options: Options = {}) {
  return (provider: string) => ({
    get: async (selection: Array<string>) => {
      asked.push({ provider, ids: [...selection] })
      const price = provider === "anthropic" ? 2 : 1
      return {
        selection,
        models: Object.fromEntries(
          selection.map((id) => [id, { text: { input: { price }, output: { price } } }]),
        ),
        stale: false,
        fetchedAt: 1000,
        available: !(options.unavailable ?? []).includes(provider),
        missing: (options.missing ?? []).includes(provider),
      }
    },
  })
}

describe("api rates: each rate is keyed by provider and model", () => {
  // covers: usage.cli-price-as
  test("each model's rates come from its own provider's catalog", async () => {
    const asked: Array<Asked> = []
    const rates = await readApiRates(catalogs(asked), ["openai/gpt-x", "anthropic/claude-y"])
    expect(asked).toEqual([
      { provider: "openai", ids: ["gpt-x"] },
      { provider: "anthropic", ids: ["claude-y"] },
    ])
    expect(Object.keys(rates.models).sort()).toEqual(["anthropic/claude-y", "openai/gpt-x"])
    expect(rates.missing).toEqual([])
    expect(rates.unavailable).toEqual([])
  })

  // covers: usage.cli-price-as
  test("the same model name on two providers keeps two rates", async () => {
    const rates = await readApiRates(catalogs([]), ["openai/gpt-x", "anthropic/gpt-x"])
    expect(rates.models["openai/gpt-x"]).not.toEqual(rates.models["anthropic/gpt-x"])
  })

  // covers: usage.cli-price-as
  test("a provider no model needs is never asked, and a fast id reads its base rates", async () => {
    const asked: Array<Asked> = []
    const rates = await readApiRates(catalogs(asked), ["openai/gpt-x-fast"])
    expect(asked).toEqual([{ provider: "openai", ids: ["gpt-x"] }])
    expect(Object.keys(rates.models)).toEqual(["openai/gpt-x-fast"])
  })

  // covers: usage.cli-price-as
  test("a provider that cannot be read leaves only its own models without rates", async () => {
    const rates = await readApiRates(catalogs([], { unavailable: ["anthropic"] }), [
      "openai/gpt-x",
      "anthropic/claude-y",
    ])
    expect(rates.models["openai/gpt-x"]).toBeDefined()
    expect(rates.models["anthropic/claude-y"]).toBeUndefined()
    expect(rates.unavailable).toEqual(["anthropic"])
    expect(rates.missing).toEqual([])
  })

  // covers: usage.cli-price-as
  test("a provider models.dev does not list is reported as missing", async () => {
    const rates = await readApiRates(catalogs([], { missing: ["nope"] }), ["nope/model-x"])
    expect(rates.missing).toEqual(["nope"])
  })

  // covers: usage.cli-price-as
  test("a model named like an object property gets its own catalog rate", async () => {
    const rates = await readApiRates(catalogs([]), ["openai/constructor"])
    expect(rates.models["openai/constructor"]).toBeDefined()
  })

  // covers: usage.cli-price-as
  test("a pair maps its source route to its whole target; a pair without = is ignored", () => {
    expect(
      priceAsMap(["claude-agent/a=anthropic/claude-y", "openai/b=openai/c", "claude-agent/e"]),
    ).toEqual(
      new Map([
        ["claude-agent/a", "anthropic/claude-y"],
        ["openai/b", "openai/c"],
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
