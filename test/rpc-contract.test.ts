import { afterAll, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { validOutput } from "./contract-kit.ts"
import { tree } from "./server-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { handlers } from "./usage-kit.ts"

const tmp = withTempDir("usage-rpc-")
afterAll(tmp.cleanup)
const path = join(tmp.dir, "opencode.db")
writeFileSync(path, tree().serialize())

const MODELS = ["anthropic/opus", "openai/small"]
const calls = {
  info: {},
  totals: { tz: "UTC", now: 10_000 },
  sessions: { from: 0, to: 1e12, models: MODELS, limit: 10 },
  session: { id: "root", models: MODELS },
  sessionDay: { id: "root", models: MODELS, from: 0, to: 1e12 },
  toolCalls: { id: "root" },
  toolCallList: { id: "root", sort: "slowest", offset: 0, limit: 10 },
} as const

type Handlers = Awaited<ReturnType<typeof handlers>>
const ask = async (h: Handlers, name: keyof typeof calls) =>
  (await h[name]?.(calls[name] as never)) as unknown

describe("the registered RPC handlers on the fixture database", () => {
  test("every method's answer validates through its output schema", async () => {
    const h = await handlers({ database: path, cache: join(tmp.dir, "c1") })
    for (const name of Object.keys(calls) as (keyof typeof calls)[]) {
      const out = await ask(h, name)
      expect(validOutput(name, out), name).toEqual(out as never)
    }
  })

  test("a second call with the cache on answers what the cache-off server answers", async () => {
    const on = await handlers({ database: path, cache: join(tmp.dir, "c2") })
    const off = await handlers({ database: path, cache: false })
    const first = await ask(on, "totals")
    expect(await ask(on, "totals")).toEqual(first) // the day files now answer
    expect(await ask(off, "totals")).toEqual(first)
    expect(await ask(on, "sessions")).toEqual(await ask(off, "sessions"))
  })
})
