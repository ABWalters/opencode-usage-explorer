import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { addNotice, addRequest, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { storePathFor } from "../src/server/db/store/paths.ts"
import { openReadyStore, syncStore } from "../src/server/db/store/sync.ts"
import { cacheTotal, usageByModel } from "../src/server/db/store/query.ts"
import { CACHE_RULES_VERSION } from "../src/model/cache-rule.ts"
import { MINUTE } from "../src/shared/time.ts"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

/** A source database and a store folder, both new and empty. */
function fixtureDirs() {
  const temp = withTempDir("usage-store-")
  cleanups.push(temp.cleanup)
  const source = join(temp.dir, "opencode.db")
  const dir = join(temp.dir, "cache")
  const db = createSourceDb(source)
  return { db, source, dir }
}

const sync = (source: string, dir: string, rebuild = false) =>
  syncStore({ sourcePath: source, dir, rebuild, now: NOW })

/** A small session: a root with two requests a minute apart and one fork copy. */
function seedRoot(db: Database) {
  addSession(db, "root", { created: NOW - 60 * MINUTE })
  addRequest(db, "root", 1, {
    start: NOW - 50 * MINUTE,
    input: 1000,
    cacheRead: 0,
    cacheWrite: 20_000,
    cost: 0.5,
  })
  addRequest(db, "root", 2, {
    start: NOW - 49 * MINUTE,
    input: 500,
    cacheRead: 2000,
    cacheWrite: 18_000,
    cost: 0.25,
  })
}

describe("CLI store refresh", () => {
  // covers: cache.store-build
  test("builds every session once and then reads nothing when nothing changed", () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    addSession(db, "other", { created: NOW - 40 * MINUTE })
    addRequest(db, "other", 1, { start: NOW - 39 * MINUTE, input: 5, cacheRead: 0, cacheWrite: 0 })
    db.close()

    const first = sync(source, dir)
    expect(first.result).toMatchObject({
      rebuilt: true,
      loaded: 2,
      removed: 0,
      sessions: 2,
      requests: 3,
    })
    const second = sync(source, dir)
    expect(second.result).toMatchObject({ rebuilt: false, loaded: 0, removed: 0 })
  })

  // covers: cache.store-refresh-changed
  test("reads a session again when a message finishes, is added, or gets a part", () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    db.close()
    sync(source, dir)

    const writer = new Database(source)
    writer.run("UPDATE session_message SET time_updated = ? WHERE id = 'root-m2'", [NOW])
    writer.close()
    expect(sync(source, dir).result.loaded).toBe(1)

    const adding = new Database(source)
    addRequest(adding, "root", 3, {
      start: NOW - 1 * MINUTE,
      input: 10,
      cacheRead: 0,
      cacheWrite: 0,
    })
    adding.run("INSERT INTO session_part VALUES ('root-m2', 'root', 0, 'text', 0, ?, '{}')", [NOW])
    adding.close()
    const after = sync(source, dir)
    expect(after.result.loaded).toBe(1)
    expect(after.result.requests).toBe(3)
  })

  // covers: cache.store-refresh-removed
  test("removes a session that OpenCode no longer has, with its requests and events", () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    addSession(db, "gone", { created: NOW - 30 * MINUTE })
    addRequest(db, "gone", 1, { start: NOW - 29 * MINUTE, input: 5, cacheRead: 0, cacheWrite: 0 })
    addNotice(db, "gone", 2, "compaction", NOW - 28 * MINUTE)
    db.close()
    sync(source, dir)

    const deleting = new Database(source)
    deleting.run("DELETE FROM session_message WHERE session_id = 'gone'")
    deleting.run("DELETE FROM session_v2 WHERE id = 'gone'")
    deleting.close()
    const result = sync(source, dir).result
    expect(result).toMatchObject({ removed: 1, sessions: 1, requests: 2, events: 0 })
  })

  // covers: cache.store-fork-copies
  test("a fork's copies of earlier messages are stored, not counted, and not judged", () => {
    const { db, source, dir } = fixtureDirs()
    addSession(db, "fork", { fork: "root", created: NOW - 10 * MINUTE })
    addRequest(db, "fork", 1, {
      start: NOW - 30 * MINUTE,
      input: 9000,
      cacheRead: 0,
      cacheWrite: 9000,
    })
    addRequest(db, "fork", 2, {
      start: NOW - 9 * MINUTE,
      input: 100,
      cacheRead: 9000,
      cacheWrite: 1000,
    })
    db.close()
    sync(source, dir)

    const store = openReadyStore(source, dir)
    const copies = store.query("SELECT counted, usable FROM requests WHERE seq = 1").get() as {
      counted: number
      usable: number
    }
    expect(copies).toEqual({ counted: 0, usable: 0 })
    expect(usageByModel(store, { from: 0, to: NOW })).toEqual([
      expect.objectContaining({ key: "anthropic/opus", tokens: 100 + 9000 + 1000 }),
    ])
    store.close()
  })

  // covers: cache.store-tokens
  test("a negative token count is stored as zero, as the usage reads count it", () => {
    const { db, source, dir } = fixtureDirs()
    addSession(db, "neg", { created: NOW - 60 * MINUTE })
    addRequest(db, "neg", 1, { start: NOW - 50 * MINUTE, input: -5, cacheRead: 0, cacheWrite: 300 })
    db.close()
    sync(source, dir)
    const store = openReadyStore(source, dir)
    expect(cacheTotal(store, { from: 0, to: NOW }).prompt).toBe(300)
    store.close()
  })

  // covers: cache.store-versions
  test("a store built with another rules version is rebuilt", () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    db.close()
    sync(source, dir)
    const path = storePathFor(source, dir)
    const editor = new Database(path)
    editor.run("UPDATE meta SET value = ? WHERE key = 'rules'", [String(CACHE_RULES_VERSION + 1)])
    editor.close()
    const outcome = sync(source, dir)
    expect(outcome.result.rebuilt).toBe(true)
    expect(outcome.result.loaded).toBe(1)
  })

  // covers: cache.store-rebuild
  test("--rebuild drops the store and loads every session again", () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    db.close()
    sync(source, dir)
    const outcome = sync(source, dir, true)
    expect(outcome.result).toMatchObject({ rebuilt: true, loaded: 1 })
  })

  // covers: cache.store-damaged
  test("a damaged store file is removed and rebuilt, because the store is disposable", () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    db.close()
    sync(source, dir)
    writeFileSync(storePathFor(source, dir), "this is not a database, and it is long enough")
    const outcome = sync(source, dir)
    expect(outcome.result).toMatchObject({ rebuilt: true, sessions: 1 })
  })

  // covers: cache.store-privacy-files
  test("the store folder and file are readable only by the user", () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    db.close()
    sync(source, dir)
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    expect(statSync(storePathFor(source, dir)).mode & 0o777).toBe(0o600)
  })

  // covers: cache.store-source-unsupported
  test("a source with an unsupported schema fails and creates no store", () => {
    const temp = withTempDir("usage-store-")
    cleanups.push(temp.cleanup)
    const source = join(temp.dir, "opencode.db")
    const dir = join(temp.dir, "cache")
    const bare = new Database(source)
    bare.run("CREATE TABLE session_v2 (id TEXT)")
    bare.close()
    expect(() => sync(source, dir)).toThrow(/not supported/)
    expect(existsSync(storePathFor(source, dir))).toBe(false)
  })

  // covers: cache.store-source-unsupported
  test("a source missing a column only the store reads fails as unsupported, with no store", () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    db.run("ALTER TABLE session_message RENAME COLUMN seq TO seq_old")
    db.close()
    expect(() => sync(source, dir)).toThrow(/session_message\.seq missing/)
    expect(existsSync(storePathFor(source, dir))).toBe(false)
  })

  // covers: cache.store-concurrent
  test("two processes syncing at once both finish and leave one consistent store", async () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    db.close()
    const cli = join(import.meta.dir, "..", "usage-explorer")
    const env = { ...process.env, XDG_CACHE_HOME: dir, TZ: "UTC" }
    const run = () =>
      Bun.spawn([process.execPath, cli, "sync", "--database", source], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      })
    const [a, b] = [run(), run()]
    const [codeA, codeB] = await Promise.all([a.exited, b.exited])
    expect([codeA, codeB]).toEqual([0, 0])
    // The CLI keeps its store in `usage-explorer/` under the cache folder it is given.
    const store = openReadyStore(source, join(dir, "usage-explorer"))
    expect(cacheTotal(store, { from: 0, to: NOW }).requests).toBe(2)
    store.close()
  })

  // covers: cache.store-concurrent
  test("four processes making the first store at once never report it busy", async () => {
    const { db, source, dir } = fixtureDirs()
    seedRoot(db)
    db.close()
    const cli = join(import.meta.dir, "..", "usage-explorer")
    for (let round = 0; round < 3; round++) {
      const env = { ...process.env, XDG_CACHE_HOME: join(dir, `round-${round}`), TZ: "UTC" }
      const procs = [1, 2, 3, 4].map(() =>
        Bun.spawn([process.execPath, cli, "sync", "--database", source], {
          env,
          stdout: "pipe",
          stderr: "pipe",
        }),
      )
      const codes = await Promise.all(procs.map((proc) => proc.exited))
      expect(codes).toEqual([0, 0, 0, 0])
    }
  })

  // covers: cache.store-damaged
  test("a damaged source is reported as such and the good store is kept", () => {
    const { db, source, dir } = fixtureDirs()
    for (let s = 0; s < 30; s++) {
      addSession(db, `s${s}`, { created: NOW - 60 * MINUTE })
      for (let q = 1; q <= 10; q++) {
        addRequest(db, `s${s}`, q, {
          start: NOW - (50 - q) * MINUTE,
          input: 1000,
          cacheRead: 2000,
          cacheWrite: 18_000,
          cost: 0.1,
        })
      }
    }
    db.run("CREATE INDEX IF NOT EXISTS idx_message_session ON session_message (session_id)")
    db.close()
    sync(source, dir)
    const storeFile = storePathFor(source, dir)
    const storeBefore = readFileSync(storeFile)
    // Overwrite everything after the first page, so the schema reads but table pages do not.
    const bytes = readFileSync(source)
    bytes.fill(0xab, 4096)
    writeFileSync(source, bytes)
    expect(() => sync(source, dir)).toThrow(/OpenCode's database could not be read/)
    expect(readFileSync(storeFile).equals(storeBefore)).toBe(true)
  })
})
