import { MINUTE, QUARTER } from "../src/shared/time.ts"
import { describe, expect, test } from "bun:test"
import { byMetric } from "../src/model/tools/aggregate.ts"
import { breakdownOf } from "../src/model/tools/breakdown.ts"
import { buildCalls } from "../src/model/tools/build.ts"
import type { UnitFacts } from "../src/model/tools/build.ts"
import { shellHint } from "../src/model/tools/hint.ts"
import { pageOf, rankCalls } from "../src/model/tools/rank.ts"
import type { ToolCallRow, ToolCallsData } from "../src/model/tools/types.ts"

const units: Array<UnitFacts> = [
  { agent: "build", depth: 0, provider: "" },
  { agent: "explore", depth: 1, provider: "" },
]
const usage = new Map([["kid", { tokens: 1000, cost: 0.5, wall: MINUTE }]])
const call = (over: Partial<ToolCallRow>): ToolCallRow => ({
  u: 0,
  tool: "shell",
  label: "git status",
  at: 1,
  ms: 10,
  chars: 100,
  status: "ok",
  ...over,
})
const data = (calls: Array<ToolCallRow>): ToolCallsData => ({
  id: "root",
  units: ["root", "kid"],
  calls,
})

const calls = buildCalls(
  data([
    call({ at: 1, ms: 50, chars: 1000 }),
    call({ at: 2, ms: 5000, label: "cd x && pnpm test", chars: 10 }),
    call({ at: 3, ms: 120_000, label: "sleep 999", status: "timeout" }),
    call({ at: 4, tool: "read", label: "a/b.ts", ms: 3, chars: 4000, u: 1 }),
    call({ at: 5, tool: "subagent", label: "Dig", sub: "explore", child: "kid", ms: QUARTER }),
    call({ at: 6, tool: "subagent", label: "Dig more", sub: "explore", child: "kid", ms: MINUTE }),
  ]),
  units,
  usage,
)

const many = (names: Array<string>) =>
  shellHint(buildCalls(data(names.map((n, at) => call({ at, label: `${n} x` }))), units, usage))

describe("buildCalls", () => {
  test("groups, estimates tokens and names the agent", () => {
    expect(calls.map((c) => c.group)).toEqual([
      "git status",
      "pnpm test",
      "sleep",
      ".ts",
      "explore",
      "explore",
    ])
    expect(calls[0]?.tok).toBe(474)
    expect(calls[3]).toMatchObject({ agent: "explore", tok: 1704 })
    expect(calls[0]?.agent).toBe("build")
  })
  test("a call's result tokens use its session's provider ratio", () => {
    const openai = buildCalls(
      data([call({ chars: 1000 })]),
      [{ agent: "build", depth: 0, provider: "openai" }, ...units.slice(1)],
      usage,
    )
    // 1,000 characters at 0.25 tokens per character, plus 64 for the call.
    expect(openai[0]?.tok).toBe(314)
  })
  test("a subagent call carries its child's exact usage and wall time, shared between resumes", () => {
    expect(calls[4]).toMatchObject({ tok: 500, cost: 0.25, ms: 30_000 })
    expect(calls[5]).toMatchObject({ tok: 500, cost: 0.25, ms: 30_000 })
  })
})

describe("breakdownOf", () => {
  const b = breakdownOf("root", calls)
  const tool = (name: string) => b.tools.find((t) => t.tool === name)

  test("one entry per tool, subagents included, most calls first", () => {
    expect(b.tools.map((t) => [t.tool, t.n])).toEqual([
      ["shell", 3],
      ["subagent", 2],
      ["read", 1],
    ])
    expect(b.calls).toBe(6)
    expect(b.tools.filter((t) => t.tool !== "subagent").sort(byMetric("time"))[0]?.tool).toBe(
      "shell",
    )
    expect(tool("read")?.tok).toBe(1704)
  })
  test("groups carry percentiles and error counts", () => {
    const shell = tool("shell")
    expect(shell?.groupTotal).toBe(3)
    const top = [...(shell?.groups ?? [])].sort(byMetric("time"))[0]
    expect(top).toMatchObject({
      group: "sleep",
      ms: 120_000,
      errors: 1,
      max: 120_000,
      p50: 120_000,
    })
  })
  test("subagents are a tool of their own, with wall time and exact usage", () => {
    expect(tool("subagent")).toMatchObject({ n: 2, ms: MINUTE, tok: 1000, cost: 0.5 })
    expect(tool("subagent")?.groups).toMatchObject([{ group: "explore", n: 2, ms: MINUTE }])
  })
})

describe("ranking", () => {
  test("slowest, largest and newest; subagents only when asked for", () => {
    expect(rankCalls(calls, "slowest")[0]?.label).toBe("sleep 999")
    expect(rankCalls(calls, "largest")[0]?.tool).toBe("read")
    expect(rankCalls(calls, "newest")[0]?.at).toBe(4)
    expect(rankCalls(calls, "slowest", { tool: "subagent" })[0]?.ms).toBe(30_000)
  })
  test("filters by tool and group", () => {
    const r = rankCalls(calls, "slowest", { tool: "shell", group: "pnpm test" })
    expect(r.map((c) => c.at)).toEqual([2])
  })
  test("a page is the window of the ranked list, with the total", () => {
    const page = pageOf(calls, { id: "root", tool: "shell", sort: "slowest", offset: 0, limit: 2 })
    expect(page.total).toBe(3)
    expect(page.calls.map((c) => c.at)).toEqual([3, 2])
    expect(pageOf(calls, { id: "root", sort: "newest", offset: 2, limit: 50 }).calls).toHaveLength(
      2,
    )
  })
  test("the page limit is clamped to 50 and an offset past the end is empty", () => {
    const many = pageOf(calls, { id: "root", sort: "slowest", offset: 0, limit: 500 })
    expect(many.calls.length).toBe(4)
    const past = pageOf(calls, { id: "root", sort: "slowest", offset: 99, limit: 3 })
    expect(past).toEqual({ total: 4, ms: 125_053, tok: 2351, calls: [] })
  })
})

describe("shellHint", () => {
  test("fires when enough shell calls are cat, sed, grep, ls…", () => {
    const hint = many([..."1234567".split(""), ...Array(8).fill("cat"), "ls", "ls"])
    expect(hint).toMatchObject({ n: 10, of: 17, names: ["cat", "ls"] })
  })
  test("stays quiet for few or a small share", () => {
    expect(many(["cat", "ls", "git"])).toBeNull()
    expect(many([...Array(10).fill("cat"), ...Array(200).fill("git")])).toBeNull()
  })
})
