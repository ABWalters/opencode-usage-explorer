import { afterAll, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { resolveConfig } from "../src/server/options.ts"
import { fixture, opus, tokens } from "./server-fixture.ts"
import { handlers } from "./usage-kit.ts"
import { withTempDir } from "./tmp-kit.ts"

const { dir, cleanup } = withTempDir("token-usage-options-")
afterAll(cleanup)

const env = { XDG_DATA_HOME: "/data", XDG_CACHE_HOME: "/cache" }
const host = { env, home: "/home/u" }

const at = (e: object, channel?: string) =>
  resolveConfig({}, { env: { XDG_DATA_HOME: "/d", ...e }, home: "/h", channel }).path

const bad = (raw: unknown) => {
  try {
    resolveConfig(raw, host)
  } catch (error) {
    return error as Error & { code?: string }
  }
  throw new Error("expected an error")
}

const db = (name: string) => {
  const path = join(dir, name)
  const f = fixture([["s", "", "S", "build", "0"]], path)
  const day = Date.UTC(2026, 0, 5, 12)
  f.msg("s", "assistant", day, { model: opus, cost: 1, tokens: tokens(1, 1), content: [] })
  f.db.close()
  return path
}

describe("defaults", () => {
  test("OpenCode's own database", () => {
    expect(resolveConfig(undefined, host)).toEqual({
      path: "/data/opencode/opencode.db",
      fillApiPricing: false,
    })
    expect(resolveConfig({}, host)).toEqual(resolveConfig(undefined, host))
  })

  test("without XDG variables the database is under the home folder", () => {
    const c = resolveConfig({}, { env: {}, home: "/home/u" })
    expect(c.path).toBe("/home/u/.local/share/opencode/opencode.db")
  })

  test("the database follows OpenCode: OPENCODE_DB, then the release channel", () => {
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
})

describe("invalid options", () => {
  test("each names the option and the shape of the value, not the value", () => {
    expect(bad({ database: 7 }).message).toContain("option `database`: expected a file path")
    expect(bad({ database: ["x"] }).message).toContain("got an array")
    expect(bad({ database: "" }).message).toContain("option `database`")
    expect(bad({ cashe: true }).message).toContain("option `cashe`: there is no such option")
    expect(bad("secret").message).toContain("expected an object of options, got string")
    expect(bad("secret").message).not.toContain("secret")
    expect(bad({ cache: 5 }).message).toContain("option `cache`: there is no such option")
    expect(bad({ apiPricingModels: ["gpt-test"] }).message).toContain(
      "option `apiPricingModels`: there is no such option",
    )
    expect(bad({ cache: 5 }).code).toBe("invalid-config")
  })
})

describe("through registerUsage", () => {
  const RANGE = { tz: "UTC", from: Date.UTC(2026, 0, 1), to: Date.UTC(2026, 0, 20), bar: "day" }

  test("a bad option fails every data read with one message; info still answers", async () => {
    const h = await handlers({ cache: 5 })
    const message = "Invalid Usage Explorer option `cache`"
    for (const name of ["totals", "sessions", "session", "toolCalls"]) {
      await expect(
        Promise.resolve(h[name]?.({ tz: "UTC", from: 0, to: 1, id: "s" } as never)),
      ).rejects.toThrow(message)
    }
    expect(await h.info?.({} as never)).toMatchObject({ host: expect.any(String) })
  })

  test("`database` picks the file the reads come from", async () => {
    const h = await handlers({ database: db("on.db") })
    const t = (await h.totals?.(RANGE as never)) as { rows: Array<unknown> }
    expect(t.rows).toHaveLength(1)
  })
})
