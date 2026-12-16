import { Database } from "bun:sqlite"
import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createUsage } from "../src/server/usage.ts"
import { MODEL_KEYS, parityFixture, utc } from "./parity-kit.ts"

/**
 * An independent check: the readers against a plain scan of the same file. The scan shares no
 * production code (no zones, no tree walk); it only sums every counted message, per model and per
 * root session. The cache is on and filled by a first pass, so closed days come from files.
 */
const dir = mkdtempSync(join(tmpdir(), "token-usage-oracle-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const path = join(dir, "opencode.db")
parityFixture(path)
const NOW = utc(11, 3)

function scan() {
  const db = new Database(path, { readonly: true })
  const parent = new Map(
    (db.query("SELECT id, parent_id FROM session_v2").all() as any[]).map((s) => [
      s.id,
      s.parent_id,
    ]),
  )
  const root = (id: string): string => (parent.get(id) ? root(parent.get(id)) : id)
  const perModel = new Map<string, number>()
  const perRoot = new Map<string, { tokens: number; cost: number }>()
  const rows = db
    .query("SELECT session_id, data FROM session_message WHERE type IN ('assistant','compaction')")
    .all() as Array<{ session_id: string; data: string }>
  for (const r of rows) {
    const d = JSON.parse(r.data)
    if (!d.tokens || !d.model) continue
    const k = d.tokens
    const tokens = k.input + k.output + k.reasoning + k.cache.read + k.cache.write
    const cost = d.cost ?? 0
    const key = `${d.model.providerID}/${d.model.id}`
    perModel.set(key, (perModel.get(key) ?? 0) + cost)
    const a = perRoot.get(root(r.session_id)) ?? { tokens: 0, cost: 0 }
    perRoot.set(root(r.session_id), { tokens: a.tokens + tokens, cost: a.cost + cost })
  }
  db.close()
  return { perModel, perRoot }
}

test("Totals and Sessions equal a plain scan of the database", async () => {
  const want = scan()
  const usage = createUsage({
    path,
    now: () => NOW,
    cache: { root: join(dir, "cache"), enabled: true },
    listModels: async () => [],
  })
  for (let pass = 0; pass < 2; pass++) {
    const t = await usage.totals({ tz: "UTC", now: NOW })
    const got = new Map<string, number>()
    for (const r of t.rows) {
      const key = t.models[r.m]?.key as string
      got.set(key, (got.get(key) ?? 0) + r.cost)
    }
    expect(got.size).toBe(want.perModel.size)
    for (const [k, cost] of want.perModel) expect(got.get(k)).toBeCloseTo(cost, 6)

    const s = await usage.sessions({ from: 0, to: NOW, models: MODEL_KEYS, limit: 50 })
    for (const item of s.sessions) {
      const w = want.perRoot.get(item.id)
      expect(item.tokens).toBe(w?.tokens as number)
      expect(item.cost).toBeCloseTo(w?.cost as number, 6)
    }
    expect(s.total.tokens).toBe(want.perRoot.size)
  }
  usage.close()
})
