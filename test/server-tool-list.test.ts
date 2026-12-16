import { describe, expect, test } from "bun:test"
import { rankCalls } from "../src/model/tools/rank.ts"
import type { SortKey } from "../src/model/tools/types.ts"
import { createToolCalls } from "../src/server/db/readers/tool-calls.ts"
import { validOutput } from "./contract-kit.ts"
import { fixture } from "./server-fixture.ts"
import { breakdownTree, expected, part, timed } from "./tool-tree-kit.ts"

describe("list", () => {
  const db = breakdownTree()
  const sorts: SortKey[] = ["slowest", "largest", "newest"]
  const filters = [
    {},
    { tool: "shell" },
    { tool: "shell", group: "pnpm test" },
    { tool: "subagent" },
  ]
  test("each sort and filter is the ranked list of the same calls", () => {
    const tools = createToolCalls()
    for (const sort of sorts)
      for (const filter of filters) {
        const ranked = rankCalls(expected, sort, filter)
        const page = tools.list(db, { id: "root", ...filter, sort, offset: 0, limit: 50 })
        expect(validOutput("toolCallList", page)).toEqual(page)
        expect(page).toEqual({ total: ranked.length, calls: ranked })
      }
  })
  test("paging takes a window of the same order; past the end is empty", () => {
    const tools = createToolCalls()
    const first = tools.list(db, { id: "root", sort: "slowest", offset: 0, limit: 2 })
    const second = tools.list(db, { id: "root", sort: "slowest", offset: 2, limit: 2 })
    expect(first.total).toBe(4)
    expect([...first.calls, ...second.calls].map((c) => c.id)).toEqual(
      rankCalls(expected, "slowest").map((c) => c.id),
    )
    expect(tools.list(db, { id: "root", sort: "slowest", offset: 99, limit: 2 })).toEqual({
      total: 4,
      calls: [],
    })
  })
  test("a secret in a label is masked before it leaves the server", () => {
    const f = fixture([["root", "", "Root", "build", "900"]])
    f.db.run("UPDATE session_v2 SET parent_id = NULL WHERE parent_id = ''")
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
