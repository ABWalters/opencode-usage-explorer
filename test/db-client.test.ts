import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDbClient } from "../src/server/db/client.ts"
import type { DbError } from "../src/server/db/errors.ts"
import { fixture } from "./server-fixture.ts"

const dir = mkdtempSync(join(tmpdir(), "token-usage-db-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const path = join(dir, "opencode.db")
fixture([["root", "", "Root", "build", "900"]], path).db.close()

const testWorker = new URL("./db-test-worker.ts", import.meta.url)
const clients: { close(): void }[] = []
const client = (opts: { timeoutMs?: number; path?: string; real?: boolean } = {}) => {
  const c = createDbClient({
    path: () => opts.path ?? path,
    workerUrl: opts.real ? undefined : testWorker,
    timeoutMs: opts.timeoutMs,
  })
  clients.push(c)
  return c
}
afterAll(() => {
  for (const c of clients) c.close()
})

describe("the database Worker", () => {
  test("answers a named read from a database it opens read-only", async () => {
    const c = client()
    expect(await c.call("echo", { a: 1 })).toEqual({ a: 1 })
    expect(await c.call("count")).toBe(1)
  })

  test("the shipped worker answers its own readers", async () => {
    const meta = await client({ real: true }).call<{ id: string; title: string }[]>("meta")
    expect(meta.map((s) => [s.id, s.title])).toEqual([["root", "Root"]])
  })

  test("a query error and an unknown reader come back as errors, not hangs", async () => {
    const c = client()
    await expect(c.call("broken")).rejects.toMatchObject({ code: "query" })
    await expect(c.call("nope")).rejects.toThrow("Unknown reader nope")
    expect(await c.call("count")).toBe(1) // the Worker is still usable
  })

  test("a crashed Worker fails the call and the next call starts a new one", async () => {
    const c = client()
    expect(await c.call("count")).toBe(1)
    await expect(c.call("crash")).rejects.toMatchObject({ code: "worker-crashed" })
    expect(await c.call("count")).toBe(1)
  })

  test("a call that takes too long times out, and the Worker is replaced", async () => {
    const c = client({ timeoutMs: 100 })
    const started = performance.now()
    await expect(c.call("hang")).rejects.toMatchObject({ code: "timeout" })
    expect(performance.now() - started).toBeLessThan(2000)
    expect(await c.call("count")).toBe(1)
  })

  test("a database with a missing column fails every read with unsupported-schema", async () => {
    const bad = join(dir, "bad.db")
    const f = fixture([["root", "", "Root", "build", "900"]], bad)
    f.db.run("ALTER TABLE session_message DROP COLUMN time_updated")
    f.db.close()
    const c = client({ path: bad })
    const err = (await c.call("count").catch((e) => e)) as DbError
    expect(err.code).toBe("unsupported-schema")
    expect(err.message).toBe(
      "This OpenCode version is not supported: column session_message.time_updated missing. " +
        "Update OpenCode or the plugin.",
    )
    const again = (await c.call("echo", 1).catch((e) => e)) as DbError
    expect(again.code).toBe("unsupported-schema")
  })
})
