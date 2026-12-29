import { MINUTE } from "../src/shared/time.ts"
import { describe, expect, test } from "bun:test"
import { createToolCalls } from "../src/server/db/readers/tool-calls.ts"
import { validOutput } from "./contract-kit.ts"
import { breakdownTree, part, timed } from "./tool-tree-kit.ts"
import { fixture } from "./server-fixture.ts"

/** A child session on `providerID` that makes one read of `chars` characters. */
function readOn(providerID: string, chars: number) {
  const f = fixture([
    ["root", "", "Root", "build", "900"],
    ["child", "root", "Child", "explore", "1000"],
  ])
  f.msg("child", "assistant", 1000, {
    content: [
      part(
        "read",
        {
          status: "completed",
          input: { filePath: "src/child.ts" },
          content: [{ text: "x".repeat(chars) }],
        },
        { time: timed(1000, 7) },
      ),
    ],
  })
  f.msg("child", "assistant", 2000, {
    model: { providerID, id: "model" },
    cost: 0,
    tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { completed: 2000 },
    content: [],
  })
  return createToolCalls()
    .breakdown(f.db, { id: "root" })
    .tools.find((t) => t.tool === "read")
}

describe("breakdown numbers", () => {
  test("match the aggregate of the same calls, with the subagent's exact usage", () => {
    const b = createToolCalls().breakdown(breakdownTree(), { id: "root" })
    expect(validOutput("toolCalls", b)).toEqual(b)
    expect(b.calls).toBe(6)
    expect(b.ordinary).toMatchObject({ n: 4, ms: 125_053, tok: 2310 })
    // Hand-summed from the six calls in tool-tree-kit.
    const by = (t: string) => b.tools.find((x) => x.tool === t)
    expect(by("shell")).toMatchObject({
      n: 3,
      ms: 125_050,
      tok: 606,
      cost: 0,
      p50: 5000,
      p95: 120_000,
      max: 120_000,
      errors: 1,
      groupTotal: 3,
    })
    expect(by("read")).toMatchObject({ n: 1, ms: 3, tok: 1704, groupTotal: 1 })
    expect(by("subagent")).toMatchObject({ n: 2, p50: 30_000, groupTotal: 1 })
    expect(by("shell")?.groups.map((g) => [g.group, g.n, g.ms, g.tok])).toEqual([
      ["git status", 1, 50, 474],
      ["pnpm test", 1, 5000, 68],
      ["sleep", 1, 120_000, 64],
    ])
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
  test("ordinary calls from a child session contribute to the tree totals", () => {
    // covers: usage.calls-matrix, usage.calls-subagent-section
    const f = fixture([
      ["root", "", "Root", "build", "900"],
      ["child", "root", "Child", "explore", "1000"],
    ])
    f.msg("child", "assistant", 1000, {
      content: [
        part(
          "read",
          { status: "completed", input: { filePath: "src/child.ts" }, content: [{ text: "x" }] },
          { time: timed(1000, 7) },
        ),
      ],
    })
    const b = createToolCalls().breakdown(f.db, { id: "root" })
    expect(b.ordinary).toMatchObject({ n: 1, ms: 7 })
    expect(b.tools.find((tool) => tool.tool === "read")).toMatchObject({ n: 1, ms: 7 })
  })
})

describe("estimated result tokens by provider", () => {
  test("a call in an OpenAI session uses the OpenAI ratio, one in an Anthropic session its own", () => {
    // covers: usage.calls-token-estimate
    // 1,000 characters: 0.25 per character plus 64 for OpenAI, 0.41 per character plus 64 for Anthropic.
    expect(readOn("openai", 1000)).toMatchObject({ tok: 314 })
    expect(readOn("anthropic", 1000)).toMatchObject({ tok: 474 })
  })
})
