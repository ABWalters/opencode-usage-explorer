import { describe, expect, test } from "bun:test"
import { standaloneBreakdown } from "../src/model/standalone-aggregates.ts"

describe("standalone model×agent aggregates", () => {
  // covers: usage.subscription-api-estimate
  test("keeps all bounded parent groups and cross-filters from the same aggregates", () => {
    const groups = Array.from({ length: 200 * 50 }, (_, index) => ({
      model: Math.floor(index / 50),
      agent: index % 50,
      tokens: 1,
      input: 1,
      output: 0,
      cache: 0,
      recordedUsd: 0.001,
    }))
    const all = standaloneBreakdown(groups, null, "tokens")
    expect(all.modelTable).toHaveLength(200)
    expect(all.agentTable).toHaveLength(50)
    expect(all.modelSum.tokens).toBe(10_000)
    expect(all.agentSum.cost).toBeCloseTo(10)

    const agent = standaloneBreakdown(groups, { kind: "agent", index: 49 }, "tokens")
    expect(agent.modelTable).toHaveLength(200)
    expect(agent.modelSum.tokens).toBe(200)
    expect(agent.agentTable).toHaveLength(50)

    const model = standaloneBreakdown(groups, { kind: "model", index: 199 }, "tokens")
    expect(model.modelTable).toHaveLength(200)
    expect(model.agentTable).toHaveLength(50)
    expect(model.agentSum.tokens).toBe(50)
  })

  test("sorts exact rows by the active metric with deterministic group-index ties", () => {
    const groups = [
      { model: 2, agent: 1, tokens: 9, input: 9, output: 0, cache: 0, recordedUsd: 0.1 },
      { model: 0, agent: 0, tokens: 8, input: 8, output: 0, cache: 0, recordedUsd: 5 },
      { model: 1, agent: 2, tokens: 9, input: 9, output: 0, cache: 0, recordedUsd: 2 },
      { model: 1, agent: 0, tokens: 3, input: 3, output: 0, cache: 0, recordedUsd: 2 },
    ]

    const tokens = standaloneBreakdown(groups, null, "tokens")
    expect(tokens.modelTable.map((row) => row.group)).toEqual([1, 2, 0])
    expect(tokens.agentTable.map((row) => row.group)).toEqual([0, 1, 2])

    const cost = standaloneBreakdown(groups, null, "cost")
    expect(cost.modelTable.map((row) => row.group)).toEqual([0, 1, 2])
    expect(cost.agentTable.map((row) => row.group)).toEqual([0, 2, 1])
  })
})
