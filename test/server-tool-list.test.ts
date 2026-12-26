import { describe, expect, test } from "bun:test"
import type { SortKey } from "../src/wire/tools.ts"
import { createToolCalls } from "../src/server/db/readers/tool-calls.ts"
import { validOutput } from "./contract-kit.ts"
import { fixture } from "./server-fixture.ts"
import { breakdownTree, expected, part, timed } from "./tool-tree-kit.ts"

describe("list", () => {
  const db = breakdownTree()
  // Hand-ranked from the six calls in tool-tree-kit (subagent calls only list when filtered): ids, oldest first.
  const cases: Array<[Record<string, string>, SortKey, Array<number>]> = [
    [{}, "slowest", [2, 0, 1, 3]],
    [{}, "largest", [3, 1, 0, 2]],
    [{}, "newest", [3, 2, 1, 0]],
    [{ tool: "shell" }, "slowest", [2, 0, 1]],
    [{ tool: "shell", group: "pnpm test" }, "largest", [0]],
    [{ tool: "subagent" }, "newest", [5, 4]],
  ]
  test("each sort and filter lists the calls in the hand-ranked order", () => {
    const tools = createToolCalls()
    for (const [filter, sort, ids] of cases) {
      const page = tools.list(db, { id: "root", ...filter, sort, offset: 0, limit: 50 })
      expect(validOutput("toolCallList", page)).toEqual(page)
      expect(
        [page.total, page.calls.map((c) => c.id)],
        `${sort} ${JSON.stringify(filter)}`,
      ).toEqual([ids.length, ids])
      expect(page.calls).toEqual(ids.map((id) => expected[id] as never))
    }
  })
  test("paging takes a window of the same order; past the end is empty", () => {
    const tools = createToolCalls()
    const first = tools.list(db, { id: "root", sort: "slowest", offset: 0, limit: 2 })
    const second = tools.list(db, { id: "root", sort: "slowest", offset: 2, limit: 2 })
    expect(first.total).toBe(4)
    expect([...first.calls, ...second.calls].map((c) => c.id)).toEqual([2, 0, 1, 3])
    expect(tools.list(db, { id: "root", sort: "slowest", offset: 99, limit: 2 })).toEqual({
      total: 4,
      ms: 125_053,
      tok: 2310,
      calls: [],
    })
  })
  test("failed only matches errors and timeouts beyond the first unfiltered page", () => {
    // covers: usage.calls-failed-only
    const f = fixture([["root", "", "Root", "build", "900"]])
    const content = [
      ...Array.from({ length: 10 }, (_, i) =>
        part(
          "shell",
          { status: "completed", input: { command: `ok-${i}` } },
          { time: timed(1000 + i, 100) },
        ),
      ),
      part(
        "shell",
        { status: "error", input: { command: "bad" }, metadata: { exit: 2 } },
        { time: timed(2000, 3) },
      ),
      part(
        "shell",
        { status: "completed", input: { command: "stuck" }, metadata: { timeout: true } },
        { time: timed(2001, 2) },
      ),
    ]
    f.msg("root", "assistant", 3000, { content })
    const tools = createToolCalls()
    const unfiltered = tools.list(f.db, {
      id: "root",
      sort: "slowest",
      offset: 0,
      limit: 10,
    })
    const failed = tools.list(f.db, {
      id: "root",
      sort: "slowest",
      failedOnly: true,
      offset: 0,
      limit: 1,
    })
    expect(unfiltered.calls.every((call) => call.status === "ok")).toBe(true)
    expect(failed).toMatchObject({ total: 2, ms: 5, tok: 128 })
    expect(failed.calls.map((call) => call.status)).toEqual(["error"])
  })
  test("a secret in a label is masked before it leaves the server", () => {
    const f = fixture([["root", "", "Root", "build", "900"]])
    f.msg("root", "assistant", 1000, {
      content: [
        part(
          "shell",
          { status: "completed", input: { command: "TOKEN=supersecret123 pnpm run" } },
          { time: timed(1000, 10) },
        ),
      ],
    })
    const page = createToolCalls().list(f.db, { id: "root", sort: "newest", offset: 0, limit: 5 })
    const text = JSON.stringify(page)
    expect(text).not.toContain("supersecret123")
    expect(page.calls[0]?.label).toContain("***")
  })
})
