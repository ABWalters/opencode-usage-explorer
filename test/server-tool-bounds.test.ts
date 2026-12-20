import { describe, expect, test } from "bun:test"
import { createToolCalls } from "../src/server/db/readers/tool-calls.ts"
import { CACHE_TTL_MS } from "../src/server/db/readers/tools/cache.ts"
import { GROUPS_MAX } from "../src/wire/tools.ts"
import type { CallsPage, ToolAgg, ToolBreakdown } from "../src/wire/tools.ts"
import { bytesOf, RESPONSE_MAX_BYTES, validOutput } from "./contract-kit.ts"
import { fixture } from "./server-fixture.ts"
import { part, timed } from "./tool-tree-kit.ts"

const pad = (n: number) => "arg".repeat(n)

/**
 * A big tree: 5,000 shell calls over 400 binaries (plus `git status`), 400 read calls over 400
 * extensions, one very slow call and one read with a huge result. Labels run long on purpose.
 */
function bigTree() {
  const f = fixture([["big", "", "Big", "build", "900"]])
  let t = 1000
  for (let m = 0; m < 200; m++) {
    const content = []
    for (let k = 0; k < 25; k++) {
      const i = m * 25 + k
      const command =
        i % 3 === 0 ? `git status --short ${pad(40)} ${i}` : `tool${i % 400} run ${pad(40)} ${i}`
      content.push(
        part(
          "shell",
          { status: "completed", input: { command }, content: [{ text: "z".repeat(i % 50) }] },
          { time: timed(t, i % 97) },
        ),
      )
      t += 3
    }
    f.msg("big", "assistant", t, { content })
  }
  const reads = Array.from({ length: 400 }, (_, i) =>
    part(
      "read",
      { status: "completed", input: { filePath: `dir/file${i}.ext${i}` }, content: [] },
      { time: timed(t + i, 2) },
    ),
  )
  f.msg("big", "assistant", t + 500, { content: reads })
  f.msg("big", "assistant", t + 600, {
    content: [
      part(
        "shell",
        { status: "completed", input: { command: "slowone" } },
        { time: timed(t + 700, 9_000_000) },
      ),
      part(
        "read",
        {
          status: "completed",
          input: { filePath: "x.huge" },
          content: [{ text: "h".repeat(1_000_000) }],
        },
        { time: timed(t + 800, 4) },
      ),
    ],
  })
  return f.db
}

const names = (t: ToolAgg | undefined) => new Set(t?.groups.map((g) => g.group))

describe("bounds", () => {
  const db = bigTree()
  const tools = createToolCalls()

  test("the breakdown of ~5,000 calls stays small, with the groups bounded and counted", () => {
    const b = validOutput("toolCalls", tools.breakdown(db, { id: "big" })) as ToolBreakdown
    expect(bytesOf(b)).toBeLessThan(RESPONSE_MAX_BYTES)
    expect(b.calls).toBe(5402)
    expect(b.ordinary.n).toBe(5402)
    expect(b.toolTotal).toBe(2)
    const shell = b.tools.find((t) => t.tool === "shell")
    const read = b.tools.find((t) => t.tool === "read")
    expect(shell?.groups.length).toBeLessThanOrEqual(GROUPS_MAX)
    expect(read?.groups.length).toBeLessThanOrEqual(GROUPS_MAX)
    expect(shell?.groupTotal).toBe(402)
    expect(read?.groupTotal).toBe(401)
  })

  test("the groups kept include the top ones by calls, time and tokens", () => {
    const b = tools.breakdown(db, { id: "big" })
    const shell = b.tools.find((t) => t.tool === "shell")
    const read = b.tools.find((t) => t.tool === "read")
    expect(names(shell).has("git status")).toBe(true)
    expect(names(shell).has("slowone")).toBe(true)
    expect(names(read).has(".huge")).toBe(true)
  })

  test("exact totals survive more than 100 tools and keep a rare dispatch visible", () => {
    // covers: usage.calls-matrix
    const f = fixture([
      ["root", "", "Root", "build", "900"],
      ["kid", "root", "Kid", "explore", "1000"],
    ])
    const content = Array.from({ length: 101 }, (_, i) =>
      part(`tool-${i}`, { status: "completed", input: { command: `call-${i}` } }),
    )
    content.push(
      part("subagent", {
        status: "completed",
        input: { agent: "explore", description: "Rare dispatch" },
        metadata: { sessionID: "kid" },
      }),
    )
    f.msg("root", "assistant", 1000, { content })
    const b = createToolCalls().breakdown(f.db, { id: "root" })
    expect(b.ordinary.n).toBe(101)
    expect(b.toolTotal).toBe(101)
    expect(b.tools).toHaveLength(100)
    expect(b.tools.some((tool) => tool.tool === "subagent")).toBe(true)
    expect(b.tools.find((tool) => tool.tool === "subagent")?.n).toBe(1)
  })

  test("a page of 50 with long labels stays small; the limit is clamped to 50", () => {
    const page = validOutput(
      "toolCallList",
      tools.list(db, { id: "big", tool: "shell", sort: "newest", offset: 0, limit: 500 }),
    ) as CallsPage
    expect(page.calls.length).toBe(50)
    expect(page.total).toBe(5001)
    expect(Math.max(...page.calls.map((c) => c.label.length))).toBeGreaterThan(100)
    expect(bytesOf(page)).toBeLessThan(RESPONSE_MAX_BYTES)
  })
})

describe("cache", () => {
  test("a second list over an unchanged tree does not run the query again", () => {
    const f = bigTree()
    let builds = 0
    const tools = createToolCalls({ onBuild: () => builds++ })
    tools.list(f, { id: "big", sort: "slowest", offset: 0, limit: 3 })
    tools.list(f, { id: "big", tool: "read", sort: "largest", offset: 0, limit: 3 })
    tools.breakdown(f, { id: "big" })
    expect(builds).toBe(1)
  })

  test("a new message invalidates it; so does the TTL", () => {
    const f = fixture([["root", "", "Root", "build", "900"]])
    f.msg("root", "assistant", 1000, {
      content: [part("shell", { status: "completed", input: { command: "ls" } })],
    })
    let builds = 0
    let clock = 0
    const tools = createToolCalls({ now: () => clock, onBuild: () => builds++ })
    const req = { id: "root", sort: "newest" as const, offset: 0, limit: 10 }
    expect(tools.list(f.db, req).total).toBe(1)
    f.msg("root", "assistant", 2000, {
      content: [part("shell", { status: "completed", input: { command: "pwd" } })],
    })
    expect(tools.list(f.db, req).total).toBe(2)
    expect(builds).toBe(2)
    clock += CACHE_TTL_MS + 1
    tools.list(f.db, req)
    expect(builds).toBe(3)
  })
})
