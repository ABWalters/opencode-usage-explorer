import { afterAll, describe, expect, test } from "bun:test"
import { realpathSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { createUsage } from "../src/server/usage.ts"
import { CONTRACT_VERSION } from "../src/wire/info.ts"
import { fixture, opus, tokens } from "./server-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"

const tmp = withTempDir("token-usage-info-")
const dir = realpathSync(tmp.dir)
afterAll(tmp.cleanup)

const CLOCK = 1_000_000_000_000

function dbAt(name: string, times: Array<number>): string {
  const path = join(dir, name)
  const f = fixture([], path)
  for (const t of times) {
    f.msg("s", "assistant", t, { model: opus, cost: 1, tokens: tokens(1, 1) })
  }
  f.db.close()
  return path
}

const hostname = () => "box"

const costs = (t: { rows: Array<{ cost: number }> }) => t.rows.reduce((n, r) => n + r.cost, 0)

const range = (from: number, to: number) => ({ tz: "UTC", from, to, bar: "day" as const })

describe("info", () => {
  test("reports the host and a dbKey with the real database path", async () => {
    const path = dbAt("a.db", [])
    const info = await createUsage({
      path,
      listModels: async () => [],
      hostname,
    }).info()
    expect(info).toEqual({
      host: "box",
      dbKey: `box:${join(dir, "a.db")}`,
      contractVersion: CONTRACT_VERSION,
      fillApiPricing: false,
    })
  })

  test("a symlink to the same database yields the same dbKey", async () => {
    const path = dbAt("linked.db", [])
    const link = join(dir, "link.db")
    symlinkSync(path, link)
    const opts = { listModels: async () => [], hostname }
    const direct = await createUsage({ ...opts, path }).info()
    const viaLink = await createUsage({ ...opts, path: link }).info()
    expect(viaLink.dbKey).toBe(direct.dbKey)
  })

  test("two different database files give different keys", async () => {
    const opts = { listModels: async () => [], hostname }
    const a = await createUsage({ ...opts, path: dbAt("one.db", []) }).info()
    const b = await createUsage({ ...opts, path: dbAt("two.db", []) }).info()
    expect(a.dbKey).not.toBe(b.dbKey)
  })

  test("a missing database does not throw; the unresolved path is used", async () => {
    const path = join(dir, "missing.db")
    const info = await createUsage({
      path,
      listModels: async () => [],
      hostname,
    }).info()
    expect(info.dbKey).toBe(`box:${path}`)
  })
})

describe("totals honours the range", () => {
  // Messages at CLOCK-2000, CLOCK-500 and CLOCK+500: the range decides which of them count.
  const path = dbAt("clock.db", [CLOCK - 2000, CLOCK - 500, CLOCK + 500])
  const usage = createUsage({ path, listModels: async () => [], now: () => CLOCK })

  test("a message after the range end is excluded, even when it is before the real clock", async () => {
    expect(costs(await usage.totals(range(CLOCK - 1000, CLOCK - 100)))).toBe(1)
  })

  test("a range that reaches past the real clock includes a message after it", async () => {
    expect(costs(await usage.totals(range(CLOCK - 3000, CLOCK)))).toBe(2)
    expect(costs(await usage.totals(range(CLOCK - 3000, CLOCK + 1000)))).toBe(3)
  })
})
