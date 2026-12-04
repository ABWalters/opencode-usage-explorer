import type { Database } from "bun:sqlite"
import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { withRollup } from "../src/server/rollup/index.ts"
import { fingerprintByQuarter, floorOf, readChunk } from "../src/server/rollup/source.ts"
import { openStore, readMeta, type StoredRow, storedPrints } from "../src/server/rollup/store.ts"
import {
  BACK_CHUNK,
  hotFrom,
  MAX_CHUNK,
  MIN_CHUNK,
  nextChunk,
  quarterDown,
  TARGET_ROWS,
} from "../src/server/rollup/window.ts"
import { readTotals } from "../src/server/totals.ts"
import { sameTotals } from "./rollup-expect.ts"
import { corpus, DAY, NOW, totalsAt } from "./rollup-kit.ts"

const INF = Number.POSITIVE_INFINITY
const dir = join(tmpdir(), `token-usage-shared-${process.pid}`)
mkdirSync(dir, { recursive: true })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** The file holds one consistent, fully built interval: its fingerprint matches the source's. */
function expectHealthy(db: Database, path: string) {
  const { meta, rows } = stored(path)
  expect(rows).toBeGreaterThan(0)
  expect(meta).toBeDefined()
  const m = meta as NonNullable<typeof meta>
  expect(m.lo).toBeLessThanOrEqual(floorOf(db) as number)
  const rollup = openStore(path)
  try {
    expect(storedPrints(rollup, m.lo, m.hi)).toEqual(fingerprintByQuarter(db, m.lo, m.hi))
  } finally {
    rollup.close()
  }
}

const stored = (path: string) => {
  const db = openStore(path)
  try {
    return {
      meta: readMeta(db),
      rows: (db.query("SELECT count(*) AS n FROM usage").get() as { n: number }).n,
    }
  } finally {
    db.close()
  }
}

describe("two processes sharing one rollup file", () => {
  test("a forward fill by another process between two chunks does not break the back-fill", () => {
    const db = corpus(NOW, join(dir, "a.db"))
    const path = join(dir, "a-rollup.db")
    const later = NOW + 2 * DAY
    let other = 0
    // Process A back-fills in chunks; after its first chunk, process B (a clock two days later)
    // forward-fills and adds a chunk of its own, so A's next chunk is planned on a stale interval.
    const a = withRollup(
      db,
      "a",
      {
        path,
        now: NOW,
        budgetMs: INF,
        onChunk: () => {
          if (other++ === 0) totalsAt(db, later, "UTC", { path, budgetMs: 0 })
        },
      },
      (r) => readTotals(r, "UTC"),
    )
    expect(a.complete).toBe(true)
    // A finished its build in the file (no fallback to memory) and the file is consistent.
    expectHealthy(db, path)
    sameTotals(totalsAt(db, later, "UTC", { path, budgetMs: INF }), db, later, "UTC")
    expect(stored(path).meta?.hi).toBe(hotFrom(later))
    sameTotals(a, db, NOW, "UTC")
  })

  test("rows that disagree with the meta reset the rollup instead of failing for good", () => {
    const db = corpus(NOW, join(dir, "b.db"))
    const path = join(dir, "b-rollup.db")
    totalsAt(db, NOW, "UTC", { path, budgetMs: 0 })
    // Split brain: a row inside the not yet filled part, as a lost update would leave it.
    const store = openStore(path)
    const lo = (readMeta(store) as { lo: number }).lo
    const next = readChunk(db, lo - BACK_CHUNK, lo)[0] as StoredRow
    store.run("INSERT INTO usage VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1, ?, ?)", [
      next.q,
      next.sid,
      next.model,
      next.first,
      next.last,
    ])
    store.close()
    let t = totalsAt(db, NOW, "UTC", { path, budgetMs: INF })
    for (let i = 0; i < 5 && !t.complete; i++) t = totalsAt(db, NOW, "UTC", { path, budgetMs: INF })
    sameTotals(t, db, NOW, "UTC")
    expectHealthy(db, path)
  })
})

describe("the back-fill chunk follows the rows it reads", () => {
  test("dense chunks shrink it, sparse chunks grow it, within the limits", () => {
    expect(nextChunk(DAY, 8 * TARGET_ROWS)).toBe(quarterDown(DAY / 4))
    expect(nextChunk(DAY, 1)).toBe(2 * DAY)
    expect(nextChunk(DAY, TARGET_ROWS)).toBe(DAY)
    expect(nextChunk(MIN_CHUNK, 9999)).toBe(MIN_CHUNK)
    expect(nextChunk(MAX_CHUNK, 1)).toBe(MAX_CHUNK)
  })

  test("a zero budget fills in small chunks and still converges, keeping its size in the file", () => {
    const db = corpus(NOW, join(dir, "c.db"))
    const path = join(dir, "c-rollup.db")
    let chunks = 0
    const one = () =>
      withRollup(db, "c", { path, now: NOW, budgetMs: 0, onChunk: () => chunks++ }, (r) =>
        readTotals(r, "UTC"),
      )
    let t = one()
    for (let i = 0; i < 800 && !t.complete; i++) t = one()
    sameTotals(t, db, NOW, "UTC")
    const size = stored(path).meta?.chunk as number
    expect(size).toBeGreaterThanOrEqual(MIN_CHUNK)
    expect(size).toBeLessThanOrEqual(MAX_CHUNK)
    expect(chunks).toBeGreaterThan(1)
  })
})
