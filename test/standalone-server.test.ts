import { describe, expect, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { startStandaloneServer } from "../src/standalone/server.ts"
import { StandaloneTotalsResponse } from "../src/standalone/contract.ts"
import { CALLS_PAGE_MAX } from "../src/wire/tools.ts"
import { MAX_WINDOW_MS } from "../src/shared/time.ts"
import { tree } from "./server-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"

function databaseAt(path: string) {
  const db = tree()
  writeFileSync(path, db.serialize())
  db.close()
}

describe("standalone local server", () => {
  // covers: usage.serve-command, usage.serve-built-assets, usage.serve-api,
  // usage.standalone-shared-core, usage.serve-exact-totals
  test("serves assets and bounded same-origin aggregate requests on loopback", async () => {
    const { dir, cleanup } = withTempDir("usage-serve-")
    const assets = join(dir, "built")
    const dbPath = join(dir, "opencode.db")
    mkdirSync(join(assets, "assets"), { recursive: true })
    writeFileSync(join(assets, "index.html"), "<!doctype html><title>Usage Explorer</title>")
    writeFileSync(join(assets, "assets", "app.js"), "export {}")
    databaseAt(dbPath)
    const server = await startStandaloneServer({
      port: 0,
      database: dbPath,
      assetDir: assets,
      apiPricing: false,
    })
    try {
      expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
      const page = await fetch(server.url)
      expect(page.status).toBe(200)
      expect(await page.text()).toContain("Usage Explorer")

      const config = await fetch(`${server.url}/api/config`)
      expect(await config.json()).toEqual({ fillApiPricing: false })
      expect(config.headers.get("access-control-allow-origin")).toBeNull()

      const totals = await fetch(`${server.url}/api/totals`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: server.url },
        body: JSON.stringify({ tz: "UTC", from: 0, to: 6000, bar: "day" }),
      })
      expect(totals.status).toBe(200)
      expect(totals.headers.get("access-control-allow-origin")).toBeNull()
      expect((await totals.json()).rows.length).toBeGreaterThan(0)

      const standaloneTotals = await fetch(`${server.url}/api/standaloneTotals`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tz: "UTC", from: 0, to: 6000, bar: "day" }),
      })
      expect(standaloneTotals.status).toBe(200)
      const exact = StandaloneTotalsResponse.parse(await standaloneTotals.json())
      expect(exact.model.totals).toEqual(exact.agent.totals)

      const crossOrigin = await fetch(`${server.url}/api/config`, {
        headers: { origin: "http://attacker.example" },
      })
      expect(crossOrigin.status).toBe(403)

      const wrongHost = await fetch(`${server.url}/api/config`, {
        headers: { host: `localhost:${server.port}` },
      })
      expect(wrongHost.status).toBe(403)

      const unknown = await fetch(`${server.url}/api/raw`, { method: "POST" })
      expect(unknown.status).toBe(404)

      const oversized = await fetch(`${server.url}/api/totals`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: `${" ".repeat(33 * 1024)}{}`,
      })
      expect(oversized.status).toBe(413)
    } finally {
      await server.close()
      cleanup()
    }
  })

  // covers: usage.serve-api
  test("rejects caller paths and never sends configured database paths or raw errors", async () => {
    const { dir, cleanup } = withTempDir("usage-serve-missing-")
    const assets = join(dir, "built")
    const missingPath = join(dir, "private", "opencode.db")
    mkdirSync(assets, { recursive: true })
    writeFileSync(join(assets, "index.html"), "<!doctype html>")
    const server = await startStandaloneServer({
      port: 0,
      database: missingPath,
      assetDir: assets,
    })
    try {
      const injected = await fetch(`${server.url}/api/totals`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ from: 0, to: 1, bar: "day", database: "/attacker/path" }),
      })
      expect(injected.status).toBe(400)
      expect(await injected.text()).not.toContain("/attacker/path")

      const failedRead = await fetch(`${server.url}/api/totals`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ from: 0, to: 1, bar: "day" }),
      })
      expect(failedRead.status).toBe(500)
      const text = await failedRead.text()
      expect(text).not.toContain(missingPath)
      expect(text).not.toContain("SQLITE")
      expect(text).toContain("No OpenCode database")
    } finally {
      await server.close()
      cleanup()
    }
  })

  test("rejects invalid session windows and paging before reading usage", async () => {
    const { dir, cleanup } = withTempDir("usage-serve-bounds-")
    const assets = join(dir, "built")
    const dbPath = join(dir, "missing.db")
    mkdirSync(assets, { recursive: true })
    writeFileSync(join(assets, "index.html"), "<!doctype html>")
    const server = await startStandaloneServer({ port: 0, database: dbPath, assetDir: assets })
    try {
      const requests = [
        ["sessionDay", { id: "root", models: [], from: 10, to: 0 }],
        ["sessionDay", { id: "root", models: [], from: 0, to: MAX_WINDOW_MS + 1 }],
        ["toolCallList", { id: "root", sort: "newest", offset: 0.5, limit: 10 }],
        ["toolCallList", { id: "root", sort: "newest", offset: 0, limit: 10.5 }],
        ["toolCallList", { id: "root", sort: "newest", offset: 0, limit: CALLS_PAGE_MAX + 1 }],
      ] as const
      for (const [route, body] of requests) {
        const response = await fetch(`${server.url}/api/${route}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
        expect(response.status).toBe(400)
      }
    } finally {
      await server.close()
      cleanup()
    }
  })
})
