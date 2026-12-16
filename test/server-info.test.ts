import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createUsage } from "../src/server/usage.ts"
import { CONTRACT_VERSION } from "../src/wire/info.ts"
import { fixture, opus, tokens } from "./server-fixture.ts"
import { NO_CACHE } from "./usage-kit.ts"

const dir = realpathSync(mkdtempSync(join(tmpdir(), "token-usage-info-")))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const CLOCK = 1_000_000_000_000

function dbAt(name: string, times: number[]): string {
  const path = join(dir, name)
  const f = fixture([], path)
  for (const t of times) f.msg("s", "assistant", t, { model: opus, cost: 1, tokens: tokens(1, 1) })
  f.db.close()
  return path
}

const hostname = () => "box"

describe("info", () => {
  test("reports the host and a dbKey with the real database path", async () => {
    const path = dbAt("a.db", [])
    const info = await createUsage({
      path,
      cache: NO_CACHE,
      listModels: async () => [],
      hostname,
    }).info()
    expect(info).toEqual({
      host: "box",
      dbKey: `box:${join(dir, "a.db")}`,
      contractVersion: CONTRACT_VERSION,
    })
  })

  test("a symlink to the same database yields the same dbKey", async () => {
    const path = dbAt("linked.db", [])
    const link = join(dir, "link.db")
    symlinkSync(path, link)
    const opts = { listModels: async () => [], hostname, cache: NO_CACHE }
    const direct = await createUsage({ ...opts, path }).info()
    const viaLink = await createUsage({ ...opts, path: link }).info()
    expect(viaLink.dbKey).toBe(direct.dbKey)
  })

  test("two different database files give different keys", async () => {
    const opts = { listModels: async () => [], hostname, cache: NO_CACHE }
    const a = await createUsage({ ...opts, path: dbAt("one.db", []) }).info()
    const b = await createUsage({ ...opts, path: dbAt("two.db", []) }).info()
    expect(a.dbKey).not.toBe(b.dbKey)
  })

  test("a missing database does not throw; the unresolved path is used", async () => {
    const path = join(dir, "missing.db")
    const info = await createUsage({
      path,
      cache: NO_CACHE,
      listModels: async () => [],
      hostname,
    }).info()
    expect(info.dbKey).toBe(`box:${path}`)
  })
})

describe("totals honours now", () => {
  // Messages at CLOCK-2000 and CLOCK-500; the real clock is CLOCK, so the later one is in the
  // past by the clock but after a `now` given earlier. A message at CLOCK+500 is in the future.
  const path = dbAt("clock.db", [CLOCK - 2000, CLOCK - 500, CLOCK + 500])
  const usage = createUsage({ path, cache: NO_CACHE, listModels: async () => [], now: () => CLOCK })
  const costs = (t: { rows: Array<{ cost: number }> }) => t.rows.reduce((n, r) => n + r.cost, 0)

  test("a message after the given now is excluded even before the real clock", async () => {
    const t = await usage.totals({ tz: "UTC", now: CLOCK - 1000 })
    expect(t.now).toBe(CLOCK - 1000)
    expect(costs(t)).toBe(1)
  })

  test("a later now includes a message that is after the real clock", async () => {
    expect(costs(await usage.totals({ tz: "UTC" }))).toBe(2)
    expect(costs(await usage.totals({ tz: "UTC", now: CLOCK + 1000 }))).toBe(3)
  })
})
