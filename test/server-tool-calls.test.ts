import type { Database } from "bun:sqlite"
import { describe, expect, test } from "bun:test"
import { readMeta } from "../src/server/db/readers/meta.ts"
import { createToolCalls } from "../src/server/db/readers/tool-calls.ts"
import { readToolRows } from "../src/server/db/readers/tools/raw.ts"
import { sessionTree } from "../src/server/db/readers/tree.ts"
import { fixture, tree } from "./server-fixture.ts"

/** The raw rows of a tree, as the server reads them before it builds calls. */
function readToolCalls(db: Database, req: { id: string }) {
  const units = sessionTree(readMeta(db), req.id)
  return { id: req.id, units, calls: readToolRows(db, units) }
}

const part = (name: string, state: unknown, extra: Record<string, unknown> = {}) => ({
  type: "tool",
  name,
  ...extra,
  state,
})

// Root (build) spawns child (worker), which spawns grand (explore). "other" is unrelated.
function toolTree() {
  const f = fixture([
    ["root", "", "Root", "build", "900"],
    ["child", "root", "Child", "worker", "1500"],
    ["grand", "child", "Grand", "explore", "2200"],
    ["other", "", "Other", "", "2900"],
  ])
  f.db.run("UPDATE session_v2 SET parent_id = NULL WHERE parent_id = ''")
  f.msg("root", "assistant", 1000, {
    content: [
      part(
        "shell",
        {
          status: "completed",
          input: { command: "ghp_" + "x".repeat(36) },
          content: [{ text: "abcd" }, { text: "xy" }],
          metadata: { exit: 0 },
        },
        { time: { created: 1100, ran: 1200, completed: 1500 } },
      ),
      part(
        "read",
        { status: "completed", input: { filePath: "src/a.ts" }, content: [] },
        {
          time: { created: 1300, ran: 1400, completed: 1410 },
        },
      ),
      part("shell", { status: "error", input: { command: "x".repeat(2000) } }),
    ],
  })
  f.msg("child", "assistant", 2000, {
    content: [
      part("shell", {
        status: "completed",
        input: { command: "pnpm test" },
        metadata: { exit: 2 },
      }),
      part("shell", {
        status: "completed",
        input: { command: "sleep 99" },
        metadata: { timeout: true },
        content: [],
      }),
      part(
        "subagent",
        {
          status: "completed",
          input: { agent: "explore", description: "Find the bug" },
          metadata: { sessionID: "grand" },
        },
        { time: { created: 2100, ran: 2150, completed: 2650 } },
      ),
      part("subagent", { status: "completed", input: { description: "Ghost" }, metadata: {} }),
    ],
  })
  f.msg("grand", "assistant", 2500, { content: [part("grep", { input: { pattern: "todo" } })] })
  f.msg("other", "assistant", 3000, {
    content: [part("shell", { input: { command: "ls" } })],
  })
  f.msg("root", "user", 3500, { text: "not a tool" })
  return f.db
}

describe("readToolCalls", () => {
  test("lists the tree's units root first and the calls oldest first", () => {
    const data = readToolCalls(toolTree(), { id: "root" })
    expect(data.id).toBe("root")
    expect(data.units).toEqual(["root", "child", "grand"])
    expect(data.calls.map((c) => [c.u, c.tool, c.at])).toEqual(
      [
        [0, "shell", 1100],
        [0, "read", 1300],
        [0, "shell", 1000],
        [1, "shell", 2000],
        [1, "shell", 2000],
        [1, "subagent", 2100],
        [1, "subagent", 2000],
        [2, "grep", 2500],
      ].sort((a, b) => (a[2] as number) - (b[2] as number)),
    )
  })

  test("ms and chars come from the timing and the result text", () => {
    const calls = readToolCalls(toolTree(), { id: "root" }).calls
    const first = calls.find((c) => c.tool === "shell" && c.at === 1100)
    expect(first).toMatchObject({ ms: 300, chars: 6, status: "ok" })
    expect(first).not.toHaveProperty("exit")
    expect(calls.find((c) => c.tool === "read")).toMatchObject({ ms: 10, chars: 0 })
    expect(calls.find((c) => c.tool === "subagent" && c.at === 2100)).toMatchObject({ ms: 500 })
    expect(calls.find((c) => c.at === 1000)).toMatchObject({ ms: 0, status: "error" })
  })

  test("status: error state, timeout flag, non-zero exit, else ok", () => {
    const calls = readToolCalls(toolTree(), { id: "root" }).calls
    expect(calls.find((c) => c.at === 1000)?.status).toBe("error")
    const exited = calls.find((c) => c.label === "pnpm test")
    expect(exited).toMatchObject({ status: "error", exit: 2 })
    expect(calls.find((c) => c.label === "sleep 99")).toMatchObject({ status: "timeout" })
  })

  test("labels: redacted, clipped to 300 with an ellipsis, subagent uses its description", () => {
    const calls = readToolCalls(toolTree(), { id: "root" }).calls
    const token = calls.find((c) => c.at === 1100)?.label ?? ""
    expect(token).not.toContain("ghp_xxxx")
    expect(token).toContain("***")
    const long = calls.find((c) => c.at === 1000)?.label ?? ""
    expect(long.length).toBeLessThanOrEqual(301)
    expect(long.endsWith("…")).toBe(true)
    expect(calls.find((c) => c.tool === "read")?.label).toBe("src/a.ts")
    expect(calls.find((c) => c.tool === "subagent" && c.at === 2100)?.label).toBe("Find the bug")
  })

  test("sub and child only on subagent calls; the child id is kept when present", () => {
    const calls = readToolCalls(toolTree(), { id: "root" }).calls
    const withChild = calls.find((c) => c.tool === "subagent" && c.at === 2100)
    expect(withChild).toMatchObject({ sub: "explore", child: "grand" })
    const bare = calls.find((c) => c.tool === "subagent" && c.at === 2000)
    expect(bare).not.toHaveProperty("child")
    expect(bare).not.toHaveProperty("sub")
    expect(calls.find((c) => c.tool === "shell")).not.toHaveProperty("child")
  })

  test("a subtree read leaves out the unrelated session", () => {
    const data = readToolCalls(toolTree(), { id: "child" })
    expect(data.units).toEqual(["child", "grand"])
    expect(data.calls.some((c) => c.label === "ls")).toBe(false)
  })

  test("an unknown session throws", () => {
    expect(() => createToolCalls().breakdown(tree(), { id: "nope" })).toThrow(
      "Unknown session nope",
    )
  })
})
