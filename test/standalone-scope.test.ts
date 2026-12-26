import { describe, expect, test } from "bun:test"
import { selectStandaloneScope } from "../src/gui/state/standalone-scope.ts"
import { OTHER_KEY } from "../src/model/model-key.ts"
import type { LoadedTotals } from "../src/gui/state/use-totals.ts"

const modelGroup = (key: string, tokens: number, recordedUsd: number) => ({
  key,
  name: key,
  tokens,
  recordedUsd,
})

const data = {
  models: [
    { key: "provider/a", id: "a", provider: "provider" },
    { key: OTHER_KEY, id: "other", provider: "other" },
    { key: OTHER_KEY, id: "other", provider: "other", other: true },
  ],
  agents: [
    { name: "worker", sessions: 1 },
    { name: "other", sessions: 1 },
    { name: "other", sessions: 2, other: true },
  ],
  rows: [],
  period: { basis: "day", span: 7, offset: 0 },
  now: 0,
  standalone: {
    chart: { models: [], agents: [], rows: [] },
    model: {
      totals: { tokens: 11, recordedUsd: 1.1 },
      groups: [
        modelGroup("provider/a", 4, 0.4),
        modelGroup("provider/b", 6, 0.6),
        modelGroup(OTHER_KEY, 1, 0.1),
      ],
    },
    agent: {
      totals: { tokens: 10, recordedUsd: 1 },
      groups: [
        modelGroup("worker", 7, 0.7),
        modelGroup("other", 2, 0.2),
        modelGroup("unknown", 1, 0.1),
      ],
    },
    omitted: null,
  },
} as unknown as LoadedTotals

describe("standalone whole-period scope selection", () => {
  test("selects named model and agent values from exact report groups", () => {
    expect(selectStandaloneScope(data, { kind: "model", index: 0 })).toMatchObject({
      tokens: 4,
      recordedUsd: 0.4,
    })
    expect(selectStandaloneScope(data, { kind: "model", index: 1 })).toMatchObject({
      tokens: 1,
      recordedUsd: 0.1,
    })
    expect(selectStandaloneScope(data, { kind: "agent", index: 0 })).toMatchObject({
      tokens: 7,
      recordedUsd: 0.7,
    })
    expect(selectStandaloneScope(data, { kind: "agent", index: 1 })).toMatchObject({
      tokens: 2,
      recordedUsd: 0.2,
    })
  })

  test("synthetic Other is the exact sum outside the displayed named set", () => {
    expect(selectStandaloneScope(data, { kind: "model", index: 2 })).toEqual({
      tokens: 6,
      recordedUsd: 0.6,
    })
    expect(selectStandaloneScope(data, { kind: "agent", index: 2 })).toEqual({
      tokens: 1,
      recordedUsd: 0.1,
    })
  })

  test("keeps the whole-period denominator when no group is selected", () => {
    expect(selectStandaloneScope(data, null)).toEqual({ tokens: 11, recordedUsd: 1.1 })
  })
})
