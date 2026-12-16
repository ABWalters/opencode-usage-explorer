import { describe, expect, test } from "bun:test"
import { defaultRollupPath } from "../src/server/rollup/index.ts"

describe("defaultRollupPath", () => {
  test("the environment wins; otherwise a cache file per source database", () => {
    expect(defaultRollupPath("/x/opencode.db", { OPENCODE_USAGE_ROLLUP: "/tmp/a.db" })).toBe(
      "/tmp/a.db",
    )
    const path = defaultRollupPath("/x/opencode.db", { XDG_CACHE_HOME: "/cache" })
    expect(path).toMatch(/^\/cache\/opencode\/token-usage\/rollup-[0-9a-f]{10}\.db$/)
    expect(defaultRollupPath("/y/opencode.db", { XDG_CACHE_HOME: "/cache" })).not.toBe(path)
  })
})
