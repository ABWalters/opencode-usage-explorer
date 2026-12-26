import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { createUsage } from "../src/server/usage.ts"
import { ApiPricingRequest } from "../src/wire/api-pricing.ts"
import { createRateCatalog } from "../src/server/rate-catalog.ts"
import { withTempDir } from "./tmp-kit.ts"

const db = new Database(":memory:")
db.exec(`
  CREATE TABLE session_v2 (
    id TEXT, parent_id TEXT, fork_session_id TEXT, title TEXT, agent TEXT, time_created INTEGER
  );
  CREATE TABLE session_message (
    id TEXT, session_id TEXT, type TEXT, time_created INTEGER, time_updated INTEGER, data TEXT
  );
  CREATE TABLE session_part (message_id TEXT, session_id TEXT, ordinal INTEGER, type TEXT, data TEXT);
  CREATE TABLE credential (id TEXT, integration_id TEXT, value TEXT);
  INSERT INTO session_v2 VALUES ('root', NULL, NULL, 'Root', 'root-agent', 0);
  INSERT INTO session_v2 VALUES ('child', 'root', NULL, 'Child', 'child-agent', 0);
  INSERT INTO credential VALUES (
    'sub', 'openai', '{"type":"oauth","methodID":"chatgpt-browser"}'
  );
  INSERT INTO credential VALUES ('api', 'openai', '{"type":"key","key":"not-exported"}');
`)
afterEach(() => db.exec("DELETE FROM session_message"))

const tokens = (input: number) => ({
  input,
  output: 0,
  reasoning: 0,
  cache: { read: 0, write: 0 },
})

function message(
  id: string,
  session: string,
  model: string,
  cost: number,
  input: number,
  credentialID = "sub",
  time = session === "child" ? 1_000_000 : 1000,
  providerID = "openai",
) {
  db.query(`INSERT INTO session_message VALUES (?, ?, 'assistant', ?, ?, ?)`).run(
    id,
    session,
    time,
    time,
    JSON.stringify({
      agent: `${session}-agent`,
      model: { providerID, id: model },
      credentialID,
      cost,
      tokens: tokens(input),
    }),
  )
}

const price = { text: { input: { price: 2 }, output: { price: 5 } } }
const rootRequest: ApiPricingRequest = { scope: "session", rootId: "root" }

function usage(catalog: Pick<ReturnType<typeof createRateCatalog>, "get">, enabled = true) {
  const { dir, cleanup } = withTempDir("server-api-pricing-")
  const path = join(dir, "usage.db")
  writeFileSync(path, db.serialize())
  return {
    api: createUsage({
      path,
      fillApiPricing: enabled,
      rateCatalog: catalog,
      listModels: async () => [],
      now: () => 1_000_000,
    }),
    path,
    cleanup,
  }
}

describe("server API pricing RPC", () => {
  test("recorded reads finish before catalog fetch; root scope includes older rows", async () => {
    message("old", "root", "gpt-priced", 0, 1_000_000, "sub", 1000)
    message("new", "root", "gpt-priced", 0, 1_000_000, "sub", 901_000)
    message("child", "child", "gpt-priced", 0, 1_000_000, "sub", 1_000_000)
    let beginFetch!: () => void
    const fetchStarted = new Promise<void>((resolve) => {
      beginFetch = resolve
    })
    let finishFetch!: () => void
    const fetchGate = new Promise<void>((resolve) => {
      finishFetch = resolve
    })
    let fetches = 0
    const catalog = {
      get: async (selection: Array<string>) => {
        fetches++
        beginFetch()
        await fetchGate
        return {
          selection,
          models: { "gpt-priced": price },
          stale: true,
          fetchedAt: 123,
          available: true,
        }
      },
    }
    const { api, path, cleanup } = usage(catalog)
    try {
      const requested = api.apiPricing(rootRequest)
      await fetchStarted
      const totals = await api.totals({ from: 0, to: 2_000_000, bar: "day", tz: "UTC" })
      expect(totals.rows.reduce((sum, row) => sum + row.cost, 0)).toBe(0)
      expect(fetches).toBe(1)
      const arrived = new Database(path)
      try {
        arrived.query(`INSERT INTO session_message VALUES (?, 'root', 'assistant', ?, ?, ?)`).run(
          "during-fetch",
          1_500_000,
          1_500_000,
          JSON.stringify({
            agent: "root-agent",
            model: { providerID: "openai", id: "arrived-after-discovery" },
            credentialID: "sub",
            cost: 0,
            tokens: tokens(1_000_000),
          }),
        )
      } finally {
        arrived.close()
      }
      finishFetch()
      expect(await requested).toMatchObject({
        cost: 6,
        priced: 3,
        unpriced: 1,
        eligible: 4,
        stale: true,
        fetchedAt: 123,
      })
    } finally {
      finishFetch()
      api.close()
      cleanup()
    }
  })

  test("discovers exact unfamiliar IDs and avoids ineligible and Claude lookups", async () => {
    message("paid", "root", "gpt-priced", 0.1, 1_000_000)
    message("api", "root", "gpt-priced", 0, 1_000_000, "api")
    message("unknown", "root", "gpt-priced", 0, 1_000_000, "missing")
    message("claude", "root", "claude-sonnet-5", 0, 1_000_000, "sub", 1000, "claude-agent")
    message("unfamiliar", "root", "new-exact-model", 0, 1_000_000)
    let fetches = 0
    let selected: Array<string> = []
    const catalog = {
      get: async (selection: Array<string>) => {
        fetches++
        selected = selection
        return { selection, models: { "gpt-priced": price }, stale: false, available: true }
      },
    }
    const { api, cleanup } = usage(catalog)
    try {
      expect(
        await api.apiPricing({
          scope: "range",
          window: { from: 0, to: 2_000_000 },
          focus: { kind: "model", model: "openai/not-selected" },
        }),
      ).toMatchObject({ eligible: 0, unknownRoute: 0 })
      expect(fetches).toBe(0)
      expect(await api.apiPricing(rootRequest)).toMatchObject({
        eligible: 1,
        unpriced: 1,
        unknownRoute: 2,
      })
      expect(selected).toEqual(["new-exact-model"])
    } finally {
      api.close()
      cleanup()
    }

    const disabled = usage(catalog, false)
    const fetchesBeforeDisabled = fetches
    try {
      await disabled.api.apiPricing(rootRequest)
      expect(fetches).toBe(fetchesBeforeDisabled)
    } finally {
      disabled.api.close()
      disabled.cleanup()
    }
  })

  test("prices a -fast variant from its base model at the Fast factor", async () => {
    message("base", "root", "gpt-6-luna", 0, 1_000_000)
    message("fast", "root", "gpt-6-luna-fast", 0, 1_000_000)
    message("unfactored", "root", "gpt-unfactored-fast", 0, 1_000_000)
    const lunaPrice = {
      text: { input: { price: 0.1 }, output: { price: 0.5 } },
      multipliers: [{ when: { service_tier: { equals: "priority" } }, factor: { text: 2 } }],
    }
    let selected: Array<string> = []
    const catalog = {
      get: async (selection: Array<string>) => {
        selected = selection
        return {
          selection,
          models: { "gpt-6-luna": lunaPrice, "gpt-unfactored": price },
          stale: false,
          available: true,
        }
      },
    }
    const { api, cleanup } = usage(catalog)
    try {
      const result = await api.apiPricing(rootRequest)
      // Base $0.10 plus Fast $0.20 per 1M input tokens; the unfactored variant stays unpriced.
      expect(result).toMatchObject({ eligible: 3, priced: 2, unpriced: 1 })
      expect(result.cost).toBeCloseTo(0.3, 12)
      expect([...selected].sort()).toEqual(["gpt-6-luna", "gpt-unfactored"])
    } finally {
      api.close()
      cleanup()
    }
  })

  test("model discovery follows each requested range", async () => {
    message("early", "root", "early-unlisted-model", 0, 1_000_000, "sub", 1000)
    message("late", "root", "late-unlisted-model", 0, 1_000_000, "sub", 1_500_000)
    const selections: Array<Array<string>> = []
    const catalog = {
      get: async (selection: Array<string>) => {
        selections.push(selection)
        return { selection, models: {}, stale: false, available: true }
      },
    }
    const { api, cleanup } = usage(catalog)
    try {
      await api.apiPricing({
        scope: "range",
        window: { from: 0, to: 2000 },
      })
      await api.apiPricing({
        scope: "range",
        window: { from: 1_000_000, to: 2_000_000 },
      })
      expect(selections).toEqual([["early-unlisted-model"], ["late-unlisted-model"]])
    } finally {
      api.close()
      cleanup()
    }
  })

  test("prices only the retained interval when the same model spans a dropped bucket", async () => {
    message("dropped-bucket", "root", "same-model", 0, 1_000_000, "sub", 1000)
    message("retained-bucket", "root", "same-model", 0, 1_000_000, "sub", 4_000_000)
    const catalog = {
      get: async (selection: Array<string>) => ({
        selection,
        models: { "same-model": price },
        stale: false,
        available: true,
      }),
    }
    const { api, cleanup } = usage(catalog)
    try {
      const totals = await api.totals({ from: 0, to: 7_200_000, bar: "hour", tz: "UTC" })
      expect(totals.rows.map((row) => row.t)).toEqual([0, 3_600_000])
      expect(
        await api.apiPricing({
          scope: "range",
          window: { from: 3_600_000, to: 4_000_000 },
        }),
      ).toMatchObject({ priced: 1, unpriced: 0 })
    } finally {
      api.close()
      cleanup()
    }
  })

  test("cold catalog failure returns recorded-fallback status instead of rejecting pricing", async () => {
    message("cold", "root", "cold-cache-model", 0, 1_000_000)
    const catalog = {
      get: async (selection: Array<string>) => ({
        selection,
        models: {},
        stale: false,
        available: false,
      }),
    }
    const { api, cleanup } = usage(catalog)
    try {
      expect(
        await api.apiPricing({ ...rootRequest, models: ["openai/cold-cache-model"] }),
      ).toMatchObject({
        cost: 0,
        priced: 0,
        unpriced: 1,
        eligible: 1,
        unavailable: true,
        models: [{ key: "openai/cold-cache-model", unpriced: 1 }],
      })
    } finally {
      api.close()
      cleanup()
    }
  })

  test("Other model and Other agent scopes share the configured rate snapshot", async () => {
    message("model", "root", "gpt-priced", 0, 1_000_000)
    message("agent", "child", "gpt-missing", 0, 1_000_000)
    let fetches = 0
    const { dir, cleanup: cleanCatalog } = withTempDir("server-api-pricing-catalog-")
    const catalog = createRateCatalog({
      cacheDir: dir,
      fetch: (async () => {
        fetches++
        return new Response(
          JSON.stringify({
            id: "openai",
            models: {
              "gpt-priced": { id: "gpt-priced", cost: price },
              "gpt-missing": { id: "gpt-missing", cost: price },
            },
          }),
          { status: 200 },
        )
      }) as unknown as typeof fetch,
      now: () => 1_000_000,
    })
    const { api, cleanup } = usage(catalog)
    try {
      const otherModel = ApiPricingRequest.parse({
        ...rootRequest,
        focus: { kind: "other", namedModels: ["openai/gpt-priced"] },
      })
      const otherAgent = ApiPricingRequest.parse({
        ...rootRequest,
        focus: { kind: "other", namedAgents: ["root-agent"] },
      })
      expect(await api.apiPricing(otherModel)).toMatchObject({
        cost: 2,
        priced: 1,
        eligible: 1,
      })
      expect(await api.apiPricing(otherAgent)).toMatchObject({
        cost: 2,
        priced: 1,
        eligible: 1,
      })
      expect(fetches).toBe(1)
    } finally {
      api.close()
      cleanup()
      cleanCatalog()
    }
  })

  test("returns provider-qualified partitions, with missing-rate and Other coverage kept distinct", async () => {
    message("openai", "root", "same-id", 0, 1_000_000)
    message("claude", "root", "same-id", 0, 1_000_000, "sub", 1000, "claude-agent")
    message("missing", "root", "no-rate", 0, 1_000_000)
    message("other", "root", "other", 0, 1_000_000, "sub", 1000, "claude-agent")
    const catalog = {
      get: async (selection: Array<string>) => ({
        selection,
        models: { "same-id": price },
        stale: false,
        available: true,
      }),
    }
    const { api, cleanup } = usage(catalog)
    try {
      const result = await api.apiPricing({
        ...rootRequest,
        models: ["openai/same-id", "claude-agent/same-id", "other/other"],
        other: true,
      })
      expect(result.models).toEqual([
        {
          key: "openai/same-id",
          cost: 2,
          priced: 1,
          unpriced: 0,
          unknownRoute: 0,
        },
        {
          key: "claude-agent/same-id",
          cost: 0,
          priced: 0,
          unpriced: 0,
          unknownRoute: 1,
        },
        {
          key: "other/other",
          cost: 0,
          priced: 0,
          unpriced: 0,
          unknownRoute: 0,
        },
        {
          key: "other/__usage_explorer_overflow__",
          cost: 0,
          priced: 0,
          unpriced: 1,
          unknownRoute: 1,
        },
      ])
      expect(result).toMatchObject({ priced: 1, unpriced: 1, unknownRoute: 2 })
      const noOther = await api.apiPricing({
        ...rootRequest,
        models: ["openai/same-id"],
      })
      expect(noOther.models?.map((row) => row.key)).toEqual(["openai/same-id"])
      const agentScope = await api.apiPricing({
        ...rootRequest,
        focus: { kind: "agent", agent: "root-agent" },
        models: ["openai/same-id"],
        other: true,
      })
      expect(agentScope).toMatchObject({ priced: 1, unpriced: 1, unknownRoute: 2 })
      expect(agentScope.models?.map((row) => [row.key, row.priced, row.unpriced])).toEqual([
        ["openai/same-id", 1, 0],
        ["other/__usage_explorer_overflow__", 0, 1],
      ])
    } finally {
      api.close()
      cleanup()
    }
  })

  test("Other focus fields are bounded on the request contract", () => {
    expect(
      ApiPricingRequest.safeParse({
        scope: "range",
        window: { from: 0, to: 1 },
        focus: { kind: "other", namedAgents: Array(50).fill("agent") },
      }).success,
    ).toBe(true)
    expect(
      ApiPricingRequest.safeParse({
        scope: "range",
        window: { from: 0, to: 1 },
        focus: { kind: "other", namedAgents: Array(51).fill("agent") },
      }).success,
    ).toBe(false)
  })
})
