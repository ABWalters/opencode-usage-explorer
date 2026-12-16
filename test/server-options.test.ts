import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveConfig } from "../src/server/options.ts"
import { fixture, opus, tokens } from "./server-fixture.ts"
import { handlers } from "./usage-kit.ts"

const dir = mkdtempSync(join(tmpdir(), "token-usage-options-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const env = { XDG_DATA_HOME: "/data", XDG_CACHE_HOME: "/cache" }
const host = { env, home: "/home/u" }

describe("defaults", () => {
  test("OpenCode's own database and the default cache folder", () => {
    expect(resolveConfig(undefined, host)).toEqual({
      path: "/data/opencode/opencode.db",
      cache: { root: "/cache/opencode/usage-explorer", enabled: true },
    })
    expect(resolveConfig({}, host)).toEqual(resolveConfig(undefined, host))
  })

  test("without XDG variables the folders are under the home folder", () => {
    const c = resolveConfig({}, { env: {}, home: "/home/u" })
    expect(c.path).toBe("/home/u/.local/share/opencode/opencode.db")
    expect(c.cache.root).toBe("/home/u/.cache/opencode/usage-explorer")
  })

  test("the database follows OpenCode: OPENCODE_DB, then the release channel", () => {
    const at = (e: object, channel?: string) =>
      resolveConfig({}, { env: { XDG_DATA_HOME: "/d", ...e }, home: "/h", channel }).path
    expect(at({ OPENCODE_DB: "/x/o.db" })).toBe("/x/o.db")
    expect(at({ OPENCODE_DB: "o.db" })).toBe("/d/opencode/o.db")
    expect(at({}, "latest")).toBe("/d/opencode/opencode.db")
    expect(at({}, "local")).toBe("/d/opencode/opencode-local.db")
    expect(at({ OPENCODE_DISABLE_CHANNEL_DB: "1" }, "local")).toBe("/d/opencode/opencode.db")
  })
})

describe("options", () => {
  test("`database` is used as given; ~ is the home folder; relative is under the data folder", () => {
    expect(resolveConfig({ database: "/a/b.db" }, host).path).toBe("/a/b.db")
    expect(resolveConfig({ database: "~/x/b.db" }, host).path).toBe("/home/u/x/b.db")
    expect(resolveConfig({ database: "b.db" }, host).path).toBe("/data/opencode/b.db")
  })

  test("`database` wins over OPENCODE_DB", () => {
    const e = { ...env, OPENCODE_DB: "/other.db" }
    expect(resolveConfig({ database: "/a.db" }, { ...host, env: e }).path).toBe("/a.db")
  })

  test("`cache` false turns it off; true is the default; a path moves it", () => {
    expect(resolveConfig({ cache: false }, host).cache.enabled).toBe(false)
    expect(resolveConfig({ cache: true }, host).cache).toEqual(resolveConfig({}, host).cache)
    expect(resolveConfig({ cache: "/c/usage" }, host).cache).toEqual({
      root: "/c/usage",
      enabled: true,
    })
    expect(resolveConfig({ cache: "~/c" }, host).cache.root).toBe("/home/u/c")
    expect(resolveConfig({ cache: "c" }, host).cache.root).toBe("/cache/c")
  })
})

describe("invalid options", () => {
  const bad = (raw: unknown) => {
    try {
      resolveConfig(raw, host)
    } catch (e) {
      return e as Error & { code?: string }
    }
    throw new Error("expected an error")
  }

  test("each names the option and the shape of the value, not the value", () => {
    expect(bad({ cache: 5 }).message).toContain("option `cache`: expected true, false or a folder")
    expect(bad({ cache: 5 }).message).toContain("got number")
    expect(bad({ database: 7 }).message).toContain("option `database`: expected a file path")
    expect(bad({ database: ["x"] }).message).toContain("got an array")
    expect(bad({ database: "" }).message).toContain("option `database`")
    expect(bad({ cashe: true }).message).toContain("option `cashe`: there is no such option")
    expect(bad("secret").message).toContain("expected an object of options, got string")
    expect(bad("secret").message).not.toContain("secret")
    expect(bad({ cache: 5 }).code).toBe("invalid-config")
  })
})

describe("through registerUsage", () => {
  const db = (name: string) => {
    const path = join(dir, name)
    const f = fixture([["s", "", "S", "build", "0"]], path)
    f.db.run("UPDATE session_v2 SET parent_id = NULL")
    const day = Date.UTC(2026, 0, 5, 12)
    f.msg("s", "assistant", day, { model: opus, cost: 1, tokens: tokens(1, 1), content: [] })
    f.db.close()
    return path
  }
  const NOW = Date.UTC(2026, 0, 20)

  test("a bad option fails every data read with one message; info still answers", async () => {
    const h = await handlers({ cache: 5 })
    const message = "Invalid Usage Explorer option `cache`"
    for (const name of ["totals", "sessions", "session", "toolCalls"])
      await expect(
        Promise.resolve(h[name]?.({ tz: "UTC", from: 0, to: 1, id: "s" } as never)),
      ).rejects.toThrow(message)
    expect(await h.info?.({} as never)).toMatchObject({ host: expect.any(String) })
  })

  test("`database` picks the file, and `cache` the folder the day files go to", async () => {
    const folder = join(dir, "cache-on")
    const h = await handlers({ database: db("on.db"), cache: folder })
    const t = (await h.totals?.({ tz: "UTC", now: NOW } as never)) as { rows: unknown[] }
    expect(t.rows).toHaveLength(1)
    const written = readdirSync(folder, { recursive: true }).map(String)
    expect(written.some((f) => f.endsWith("2026-01-05.json"))).toBe(true)
  })

  test("`cache` false reads the same numbers and writes nothing, even to the default folder", async () => {
    const xdg = join(dir, "xdg-cache")
    const saved = process.env.XDG_CACHE_HOME
    process.env.XDG_CACHE_HOME = xdg
    try {
      const h = await handlers({ database: db("off.db"), cache: false })
      const t = (await h.totals?.({ tz: "UTC", now: NOW } as never)) as { rows: unknown[] }
      expect(t.rows).toHaveLength(1)
      expect(existsSync(xdg)).toBe(false)
    } finally {
      if (saved === undefined) delete process.env.XDG_CACHE_HOME
      else process.env.XDG_CACHE_HOME = saved
    }
  })
})
