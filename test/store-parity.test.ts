import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { join } from "node:path"
import { addNotice, addRequest, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { createUsage } from "../src/server/usage.ts"
import { DAY } from "../src/shared/time.ts"
import { liveStore, openSource, openReadyStore, syncStore } from "../src/server/db/store/sync.ts"
import { cacheGroups, cacheTotal, usageByModel } from "../src/server/db/store/query.ts"
import type { Window } from "../src/server/db/store/query.ts"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

const window: Window = { from: NOW - 30 * DAY, to: NOW }
const MIN = 60 * 1000

/**
 * A scenario with every rule path: a root with compaction, a tool loop and a model switch; a
 * subagent that a notice reports on; a fork with copies; an interrupted message; a claude-agent
 * request; and a negative count. Times fall inside the 30-day window.
 */
const at = (minutesAgo: number) => NOW - minutesAgo * MIN

function scenario(db: Database) {
  addSession(db, "root", { created: at(600) })
  addRequest(db, "root", 1, {
    start: at(590),
    input: 2000,
    cacheRead: 0,
    cacheWrite: 30_000,
    cost: 0.4,
  })
  addRequest(db, "root", 2, {
    start: at(589),
    input: 500,
    cacheRead: 30_000,
    cacheWrite: 300,
    finish: "tool-calls",
    cost: 0.02,
  })
  addRequest(db, "root", 3, {
    start: at(588),
    input: 800,
    cacheRead: 5000,
    cacheWrite: 25_000,
    cost: 0.3,
  })
  addNotice(db, "root", 4, "user", at(580))
  addRequest(db, "root", 5, {
    start: at(560),
    input: 100,
    cacheRead: 0,
    cacheWrite: 0,
    noTokens: true,
    finish: "error",
  })
  addNotice(db, "root", 6, "compaction", at(550))
  addRequest(db, "root", 7, {
    start: at(540),
    input: 1000,
    cacheRead: 2000,
    cacheWrite: 20_000,
    cost: 0.2,
  })
  addRequest(db, "root", 8, {
    start: at(539),
    input: 1000,
    cacheRead: 2000,
    cacheWrite: 25_000,
    variant: "high",
    cost: 0.25,
  })
  addRequest(db, "root", 9, {
    start: at(100),
    input: 1000,
    cacheRead: 2000,
    cacheWrite: 25_000,
    variant: "high",
  })
  addSession(db, "child", { parent: "root", created: at(520) })
  addNotice(db, "child", 1, "user", at(520))
  addRequest(db, "child", 2, {
    start: at(519),
    input: 3000,
    cacheRead: 0,
    cacheWrite: 30_000,
    provider: "claude-agent",
    model: "haiku",
    cost: 0,
  })
  addRequest(db, "child", 3, {
    start: at(500),
    input: 900,
    cacheRead: 20_000,
    cacheWrite: 11_000,
    provider: "claude-agent",
    model: "haiku",
    cost: 0,
  })
  addSession(db, "fork", { fork: "root", created: at(300) })
  addRequest(db, "fork", 1, {
    start: at(480),
    input: 9000,
    cacheRead: 0,
    cacheWrite: 9000,
    cost: 0.1,
  })
  addRequest(db, "fork", 2, {
    start: at(200),
    input: -4,
    cacheRead: 9000,
    cacheWrite: 1000,
    provider: "openai",
    model: "luna",
    cost: 0.01,
  })
  addNotice(db, "fork", 3, "synthetic", at(190), { source: "shell" })
  addRequest(db, "fork", 4, {
    start: at(180),
    input: 200,
    cacheRead: 10_000,
    cacheWrite: 900,
    provider: "openai",
    model: "luna",
  })
}

function setup() {
  const temp = withTempDir("usage-parity-")
  cleanups.push(temp.cleanup)
  const source = join(temp.dir, "opencode.db")
  const dir = join(temp.dir, "cache")
  const db = createSourceDb(source)
  scenario(db)
  return { db, source, dir }
}

const usageLive = async (source: string) => {
  const usage = createUsage({ path: source, listModels: async () => [] })
  try {
    return await usage.report({ from: window.from, to: window.to, groupBy: "model" })
  } finally {
    usage.close()
  }
}

describe("store matches live reads", () => {
  // covers: cache.store-parity-usage
  test("usage totals per model equal the plugin's live usage read", async () => {
    const { db, source, dir } = setup()
    db.close()
    const { storePath } = syncStore({ sourcePath: source, dir, rebuild: false, now: NOW })
    const ready = new Database(storePath, { readonly: true })
    const stored = usageByModel(ready, window)
    ready.close()

    const live = await usageLive(source)
    const byKey = new Map(stored.map((row) => [row.key, row]))
    expect(live.groups.map((group) => group.key).sort()).toEqual([...byKey.keys()].sort())
    for (const group of live.groups) {
      const row = byKey.get(group.key)
      expect(row?.tokens).toBe(group.tokens)
      expect(row?.cost).toBeCloseTo(group.recordedUsd, 9)
    }
    expect(stored.reduce((sum, row) => sum + row.tokens, 0)).toBe(live.totals.tokens)
  })

  // covers: cache.store-parity-cache
  test("cache figures from the store equal a store built from scratch, before and after a change", () => {
    const { db, source, dir } = setup()
    syncStore({ sourcePath: source, dir, rebuild: false, now: NOW })
    const fresh = () => {
      const handle = openSource(source)
      try {
        return liveStore(handle, source, NOW)
      } finally {
        handle.close()
      }
    }
    const compare = () => {
      const stored = openReadyStore(source, dir)
      const memory = fresh()
      try {
        expect(cacheTotal(stored, window)).toEqual(cacheTotal(memory, window))
        expect(cacheGroups(stored, "model", window)).toEqual(cacheGroups(memory, "model", window))
        expect(cacheGroups(stored, "trigger", window)).toEqual(
          cacheGroups(memory, "trigger", window),
        )
      } finally {
        stored.close()
        memory.close()
      }
    }
    compare()

    // An incremental change: a new request continues the root after a long idle gap.
    addRequest(db, "root", 10, {
      start: NOW - 1 * MIN,
      input: 500,
      cacheRead: 1000,
      cacheWrite: 30_000,
      variant: "high",
      cost: 0.3,
    })
    db.run("UPDATE session_message SET time_updated = ? WHERE id = 'root-m8'", [NOW])
    db.close()
    syncStore({ sourcePath: source, dir, rebuild: false, now: NOW })
    compare()
    const total = cacheTotal(openReadyStore(source, dir), window)
    // The scenario reaches every reason, so the parity check is not vacuous.
    expect(total.idleMisses).toBeGreaterThan(0)
    expect(total.promptChangedMisses).toBeGreaterThan(0)
    expect(total.unexplainedMisses).toBeGreaterThan(0)
  })
})
