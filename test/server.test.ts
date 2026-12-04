import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defaultDatabasePath } from "../src/server/database.ts"
import { createUsage } from "../src/server/usage.ts"
import { fixture, opus, tokens } from "./server-fixture.ts"

// A real file database, read through createUsage the way the RPC handlers use it.
const dir = mkdtempSync(join(tmpdir(), "token-usage-"))
const path = join(dir, "opencode.db")
const f = fixture([["root", "", "Root", "build", "900"]], path)
f.msg("root", "assistant", 1000, {
  model: opus,
  cost: 1,
  tokens: tokens(5, 6),
  content: [{ type: "tool", name: "read" }],
})
f.db.close()
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const usage = createUsage({ path, listModels: async () => [], now: () => 2000 })

describe("createUsage", () => {
  test("totals, sessions and one session read from the file", async () => {
    const t = await usage.totals({ tz: "UTC" })
    expect(t.now).toBe(2000)
    expect(t.models.map((m) => m.key)).toEqual(["anthropic/opus"])
    expect(t.rows.reduce((n, r) => n + r.cost, 0)).toBe(1)

    const { sessions } = await usage.sessions({ from: 0, to: 1e12, models: [], limit: 5 })
    expect(sessions.map((s) => [s.id, s.cost])).toEqual([["root", 1]])

    const summary = await usage.session({ id: "root", models: [] })
    expect(summary.detail).toMatchObject({ cost: 1, messages: 1, tools: [["read", 1]] })
    const day = await usage.sessionDay({ id: "root", models: [], from: 0, to: 2000 })
    expect(day.detail).toMatchObject({ cost: 1, messages: 1 })
  })

  test("an unknown session rejects", async () => {
    await expect(usage.session({ id: "nope", models: [] })).rejects.toThrow("Unknown session")
  })
})

describe("defaultDatabasePath", () => {
  test("OPENCODE_USAGE_DB wins, then XDG_DATA_HOME, then ~/.local/share", () => {
    expect(defaultDatabasePath({ OPENCODE_USAGE_DB: "/x/usage.db", XDG_DATA_HOME: "/d" })).toBe(
      "/x/usage.db",
    )
    expect(defaultDatabasePath({ XDG_DATA_HOME: "/d" })).toBe("/d/opencode/opencode.db")
  })
})
