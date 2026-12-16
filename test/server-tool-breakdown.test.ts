import { MINUTE } from "../src/shared/time.ts"
import { describe, expect, test } from "bun:test"
import { aggregate } from "../src/model/tools/aggregate.ts"
import { createToolCalls } from "../src/server/db/readers/tool-calls.ts"
import { validOutput } from "./contract-kit.ts"
import { breakdownTree, expected } from "./tool-tree-kit.ts"

describe("breakdown numbers", () => {
  test("match the aggregate of the same calls, with the subagent's exact usage", () => {
    const b = createToolCalls().breakdown(breakdownTree(), { id: "root" })
    expect(validOutput("toolCalls", b)).toEqual(b)
    expect(b.calls).toBe(6)
    for (const tool of ["shell", "read", "subagent"]) {
      const ref = expected.filter((c) => c.tool === tool)
      const agg = b.tools.find((t) => t.tool === tool)
      expect(agg).toMatchObject(aggregate(tool, tool, ref))
      expect(agg?.groupTotal).toBe(new Set(ref.map((c) => c.group)).size)
      for (const g of agg?.groups ?? []) {
        expect(g).toMatchObject(
          aggregate(
            tool,
            g.group,
            ref.filter((c) => c.group === g.group),
          ),
        )
      }
    }
    expect(b.tools.find((t) => t.tool === "subagent")).toMatchObject({
      ms: MINUTE,
      tok: 1000,
      cost: 0.5,
    })
  })
  test("the sleep group counts its timeout, with p50, p95 and max from the call times", () => {
    const b = createToolCalls().breakdown(breakdownTree(), { id: "root" })
    const sleep = b.tools.find((t) => t.tool === "shell")?.groups.find((g) => g.group === "sleep")
    expect(sleep).toMatchObject({ n: 1, errors: 1, p50: 120_000, p95: 120_000, max: 120_000 })
  })
  test("an unknown session throws, for breakdown and list alike", () => {
    const tools = createToolCalls()
    expect(() => tools.breakdown(breakdownTree(), { id: "nope" })).toThrow("Unknown session nope")
    expect(() =>
      tools.list(breakdownTree(), { id: "nope", sort: "slowest", offset: 0, limit: 10 }),
    ).toThrow("Unknown session nope")
  })
})
