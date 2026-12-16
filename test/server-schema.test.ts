import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { registerUsage, type ServerContext } from "../src/server/rpc.ts"
import { fixture, opus } from "./server-fixture.ts"

const dir = mkdtempSync(join(tmpdir(), "token-usage-schema-"))
const savedDb = process.env.OPENCODE_USAGE_DB
afterAll(() => {
  if (savedDb === undefined) delete process.env.OPENCODE_USAGE_DB
  else process.env.OPENCODE_USAGE_DB = savedDb
  rmSync(dir, { recursive: true, force: true })
})

/** Registers the real handlers on a fake host and returns them by method name. */
async function handlers(path: string, version?: string) {
  process.env.OPENCODE_USAGE_DB = path
  let got: Record<string, (input: never) => unknown> = {}
  const ctx = {
    app: version ? { version } : undefined,
    model: { list: async () => [] },
    integration: { connection: {} },
    rpc: {
      register: async (_def: unknown, h: typeof got) => {
        got = h
        return { dispose() {} }
      },
    },
  } as unknown as ServerContext
  await registerUsage(ctx)
  return got
}

describe("an OpenCode database the plugin does not support", () => {
  test("every data read fails with the one clear message; info still answers", async () => {
    const path = join(dir, "old.db")
    const f = fixture([["root", "", "Root", "build", "900"]], path)
    f.db.run("ALTER TABLE session_v2 DROP COLUMN agent")
    f.db.close()
    const h = await handlers(path)
    const message =
      "This OpenCode version is not supported: column session_v2.agent missing. " +
      "Update OpenCode or the plugin."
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
    expect(await h.info?.({} as never)).toMatchObject({ dbKey: expect.stringContaining(path) })
  })

  test("the message names the tested and the running OpenCode version", async () => {
    const path = join(dir, "versions.db")
    const f = fixture([["root", "", "Root", "build", "900"]], path)
    f.db.run("ALTER TABLE session_v2 DROP COLUMN agent")
    f.db.close()
    const h = await handlers(path, "9.9.9")
    await expect(Promise.resolve(h.totals?.({ tz: "UTC" } as never))).rejects.toThrow(
      "(Tested with OpenCode 2.4.2; running 9.9.9.)",
    )
  })

  test("a newest assistant message whose usage no longer decodes is unsupported too", async () => {
    const path = join(dir, "fields.db")
    const f = fixture([["root", "", "Root", "build", "900"]], path)
    f.msg("root", "assistant", 1000, { model: opus, cost: 1, tokens: { input: 1, output: 2 } })
    f.db.close()
    const h = await handlers(path)
    await expect(Promise.resolve(h.totals?.({ tz: "UTC" } as never))).rejects.toThrow(
      "message field tokens.reasoning missing",
    )
  })
})
