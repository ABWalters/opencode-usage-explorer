import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { handlers } from "./usage-kit.ts"

const missing = join("/nonexistent-usage-explorer", "opencode.db")
const message = `No OpenCode database at ${missing}. Set the \`database\` option or start OpenCode once.`

describe("a database file that does not exist", () => {
  test("every data read fails with the one clear message, not a raw sqlite error", async () => {
    expect(existsSync(missing)).toBe(false)
    const h = await handlers({ database: missing, cache: false })
    const reads: [string, object][] = [
      ["totals", { tz: "UTC" }],
      ["sessions", { from: 0, to: 1e12, models: [], limit: 5 }],
      ["session", { id: "root", models: [] }],
      ["sessionDay", { id: "root", models: [], from: 0, to: 2000 }],
      ["toolCalls", { id: "root" }],
      ["toolCallList", { id: "root" }],
    ]
    for (const [name, input] of reads)
      await expect(Promise.resolve(h[name]?.(input as never))).rejects.toThrow(message)
  })

  test("the same message with the cache on", async () => {
    const h = await handlers({ database: missing, cache: "/nonexistent-cache-root" })
    await expect(Promise.resolve(h.totals?.({ tz: "UTC" } as never))).rejects.toThrow(message)
  })

  test("info still answers and names the missing path", async () => {
    const h = await handlers({ database: missing, cache: false })
    expect(await h.info?.({} as never)).toMatchObject({
      dbKey: expect.stringContaining(missing),
    })
  })
})
