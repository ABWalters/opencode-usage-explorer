import { describe, expect, test } from "bun:test"
import {
  modelCostAmount,
  modelCostRows,
  modelCostShare,
  modelCostTotal,
  pricingModelPartitions,
  rankModelCost,
} from "../src/model/model-cost.ts"
import type { GroupTotals } from "../src/model/buckets.ts"
import type { ApiPricingModelResult } from "../src/wire/api-pricing.ts"

const row = (group: number, cost: number): GroupTotals => ({
  group,
  cost,
  tokens: 10,
  input: 10,
  output: 0,
  cache: 0,
})

const price = (
  key: string,
  cost: number,
  priced: number,
  unpriced = 0,
  unknownRoute = 0,
): ApiPricingModelResult => ({ key, cost, priced, unpriced, unknownRoute })

describe("Model Cost basis", () => {
  test("keeps a real Other model distinct from the synthetic overflow partition", () => {
    const partitions = pricingModelPartitions(
      [
        {
          provider: "other",
          model: "other",
          amount: 1.25,
          priced: 1,
          unpriced: 0,
          unknownRoute: 0,
        },
        {
          provider: "openai",
          model: "overflowed",
          amount: 0,
          priced: 0,
          unpriced: 1,
          unknownRoute: 0,
        },
      ],
      new Set(["other/other"]),
      true,
    )
    expect(partitions).toEqual([
      {
        key: "other/other",
        cost: 1.25,
        priced: 1,
        unpriced: 0,
        unknownRoute: 0,
      },
      {
        key: "other/__usage_explorer_overflow__",
        cost: 0,
        priced: 0,
        unpriced: 1,
        unknownRoute: 0,
      },
    ])
  })

  test("combines priced amounts and uses one known-value ranking, share and total", () => {
    const rows = modelCostRows(
      [row(0, 12.5), row(1, 0), row(2, 138.43)],
      ["openai/sol", "openai/astra", "anthropic/sonnet"],
      [price("openai/sol", 36.2, 7), price("openai/astra", 64.8, 2)],
      true,
    )
    const ranked = rankModelCost(rows)
    expect(ranked.map((item) => item.amount)).toEqual([138.43, 64.8, 48.7])
    expect(modelCostTotal(ranked)).toBeCloseTo(251.93)
    expect(modelCostShare(ranked[1], modelCostTotal(ranked))).toBeCloseTo(64.8 / 251.93)
    expect(
      modelCostTotal(
        modelCostRows(
          [row(0, 12.5), row(1, 0), row(2, 138.43)],
          ["openai/sol", "openai/astra", "anthropic/sonnet"],
          [price("openai/sol", 36.2, 7), price("openai/astra", 64.8, 2)],
          false,
        ),
      ),
    ).toBeCloseTo(150.93)
  })

  test("keeps unavailable and unpriced rows as recorded fallback or unknown", () => {
    const rows = modelCostRows(
      [row(0, 12.5), row(1, 0), row(2, 4)],
      ["openai/sol", "openai/no-rate", "other/__usage_explorer_overflow__"],
      [price("openai/no-rate", 0, 0, 2), price("other/__usage_explorer_overflow__", 0, 0, 0, 1)],
      true,
    )
    expect(rows.map((item) => item.amount)).toEqual([12.5, null, 4])
    expect(rankModelCost(rows).map((item) => item.row.group)).toEqual([0, 2, 1])
  })

  test("keeps unknown and unpriced amounts distinct from genuine recorded zero", () => {
    const rows = modelCostRows(
      [row(0, 0), row(1, 0), row(2, 0)],
      ["openai/no-route", "openai/no-rate", "openai/not-applicable"],
      [price("openai/no-route", 0, 0, 0, 2), price("openai/no-rate", 0, 0, 1)],
      true,
    )
    expect(rows.map((item) => item.amount)).toEqual([null, null, 0])
    expect(modelCostAmount(rows)).toBe(0)
    expect(modelCostAmount(rows.slice(0, 2))).toBeNull()
  })
})
