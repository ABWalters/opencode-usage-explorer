import { render } from "solid-js/web"
import type { UsageApi } from "../src/fleet/types.ts"
import { UsageView } from "../src/gui/panel.tsx"
import "../src/gui/styles/index.css"
import { GROUPS } from "../src/model/group.ts"
import { createFakeApi } from "./fake.ts"
import type { CapacityScenario } from "./fake.ts"
import { CAST_NOW } from "./fixtures/cast.ts"
import type {
  StandaloneTotalsRequest,
  StandaloneTotalsResponse,
} from "../src/standalone/contract.ts"
import type { ApiPricingRequest } from "../src/wire/api-pricing.ts"
import "./themes.css"

// ?theme=dark|light|forest (default dark), ?width=<px> (default 760), ?height=<px> (default the viewport height).
const params = new URLSearchParams(location.search)
const width = Number(params.get("width") ?? 760)
const height = Number(params.get("height") ?? window.innerHeight)
const panel = document.getElementById("panel") as HTMLElement
panel.style.cssText = `width:${width}px;height:${height}px`

// Changing the attribute is all a host theme switch does: the tokens change under the mounted view.
const setTheme = (name: string) => document.documentElement.setAttribute("data-color-scheme", name)
Object.assign(window, { setTheme })
setTheme(params.get("theme") ?? "dark")

// The preview API (bun preview/serve.ts) answers the same three calls the host's RPC does.
const call = async <T,>(path: string, body: unknown): Promise<T> => {
  const response = await fetch(`http://localhost:5192${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    throw new Error(await response.text())
  }
  return (await response.json()) as T
}
// ?machines=one|two|offline|slow swaps the real-DB API for the fake fleet (preview/fake.ts);
// ?machine=<server id> opens that machine first (e.g. ssh:host-b).
const fakeFleet = {
  one: "populated",
  two: "two-machines",
  offline: "host-b-offline",
  slow: "slow",
} as const
const fake = params.get("machines") as keyof typeof fakeFleet | null
// The real-DB API has no credentials to read limits with: they come from the fake fleet,
// ?capacity=normal|near|reached|stale|loading|signed-out|error (default normal).
const limits = createFakeApi("populated", {
  capacity: (params.get("capacity") as CapacityScenario | null) ?? "normal",
})
// A fake fleet is written against the cast's clock, so the view reads its period from that clock too.
// The database-backed preview keeps the real clock.
const isFake = fake !== null && fake in fakeFleet
const baseApi: UsageApi =
  fake && fake in fakeFleet
    ? createFakeApi(fakeFleet[fake])
    : {
        defaultServer: () => "preview",
        machines: async () => [{ server: "preview", name: "preview", online: true }],
        totals: (_server, req) => call("/totals", req),
        apiPricing: (_server, req) => call("/apiPricing", req),
        capacity: (force) => limits.capacity(force),
        sessions: (_server, req) => call("/sessions", req),
        session: (_server, req) => call("/session", req),
        sessionDay: (_server, req) => call("/sessionDay", req),
        toolCalls: (_server, req) => call("/toolCalls", req),
        toolCallList: (_server, req) => call("/toolCallList", req),
      }
const pricingMode = params.get("pricing")
const pricingEnabled = ["ready", "partial", "unpriced", "unavailable", "loading"].includes(
  pricingMode ?? "",
)
const previewPricing = async (request: ApiPricingRequest) => {
  const delay = Number(params.get("pricingDelay") ?? (pricingMode === "loading" ? 1800 : 0))
  if (delay > 0) {
    await new Promise((resolve) => {
      setTimeout(resolve, delay)
    })
  }
  if (pricingMode === "unavailable") {
    const models = (request.models ?? []).map((key) => ({
      key,
      cost: 0,
      priced: 0,
      unpriced: 1,
      unknownRoute: 0,
    }))
    return {
      cost: 0,
      priced: 0,
      unpriced: models.length,
      unknownRoute: 0,
      eligible: models.length,
      stale: false,
      unavailable: true,
      models,
    }
  }
  const rows = new Map([
    [
      "openai/gpt-6.1-sol",
      pricingMode === "unpriced"
        ? { cost: 0, priced: 0, unpriced: 2, unknownRoute: 0 }
        : {
            cost: 36.2,
            priced: 8,
            unpriced: pricingMode === "partial" ? 2 : 0,
            unknownRoute: pricingMode === "partial" ? 3 : 0,
          },
    ],
    [
      "anthropic/claude-sonnet-5-5",
      pricingMode === "partial"
        ? { cost: 0, priced: 0, unpriced: 0, unknownRoute: 1 }
        : { cost: 0, priced: 0, unpriced: 0, unknownRoute: 0 },
    ],
    [
      "google/gemini-4-flash",
      pricingMode === "partial"
        ? { cost: 0, priced: 0, unpriced: 1, unknownRoute: 0 }
        : { cost: 0, priced: 0, unpriced: 0, unknownRoute: 0 },
    ],
  ])
  const models = (request.models ?? []).map((key) => ({
    key,
    ...(pricingMode === "unpriced"
      ? { cost: 0, priced: 0, unpriced: 1, unknownRoute: 0 }
      : (rows.get(key) ?? { cost: 0, priced: 0, unpriced: 0, unknownRoute: 0 })),
  }))
  const cost = models.reduce((sum, row) => sum + row.cost, 0)
  const priced = models.reduce((sum, row) => sum + row.priced, 0)
  const unpriced = models.reduce((sum, row) => sum + row.unpriced, 0)
  const unknownRoute = models.reduce((sum, row) => sum + row.unknownRoute, 0)
  return {
    cost,
    priced,
    unpriced,
    unknownRoute,
    eligible: priced + unpriced,
    stale: params.get("pricingStale") === "1",
    fetchedAt: params.get("pricingStale") === "1" ? CAST_NOW - 86_400_000 * 10 : CAST_NOW,
    models,
  }
}
const api: UsageApi = {
  ...baseApi,
  machines: async () =>
    (await baseApi.machines()).map((machine) => ({
      ...machine,
      fillApiPricing: pricingEnabled,
    })),
  totals: async (server, request) => {
    const totals = await baseApi.totals(server, request)
    const emptyAt = params.get("emptyDay") === "1" ? totals.rows[0]?.t : undefined
    return {
      ...totals,
      rows: totals.rows
        .filter((row) => row.t !== emptyAt)
        .map((row) => (pricingMode === "unpriced" ? { ...row, cost: 0 } : row)),
    }
  },
  apiPricing: (_server, request) => previewPricing(request),
}

// ?group=model|session opens that grouping first.
const group = GROUPS.find((g) => g === params.get("group"))
const standalone = params.get("adapter") === "standalone"
const standaloneTotals = async (
  request: StandaloneTotalsRequest,
): Promise<StandaloneTotalsResponse> => {
  const chart = await api.totals(api.defaultServer() ?? "preview", request)
  const models = chart.models.map(() => ({
    tokens: 0,
    recordedUsd: 0,
    groups: [] as Array<{
      key: string
      name: string
      tokens: number
      recordedUsd: number
    }>,
  }))
  const agents = chart.agents.map(() => ({
    tokens: 0,
    recordedUsd: 0,
    groups: [] as Array<{
      key: string
      name: string
      tokens: number
      recordedUsd: number
    }>,
  }))
  const pairs = new Map<string, StandaloneTotalsResponse["modelAgents"][number]>()
  for (const row of chart.rows) {
    const tokens = row.input + row.output + row.reasoning + row.cacheRead + row.cacheWrite
    const model = models[row.m]
    const agent = agents[row.a]
    model.tokens += tokens
    model.recordedUsd += row.cost
    agent.tokens += tokens
    agent.recordedUsd += row.cost
    const key = `${row.m}:${row.a}`
    const pair = pairs.get(key) ?? {
      model: row.m,
      agent: row.a,
      tokens: 0,
      input: 0,
      output: 0,
      cache: 0,
      recordedUsd: 0,
    }
    pair.tokens += tokens
    pair.input += row.input
    pair.output += row.output
    pair.cache += row.cacheRead + row.cacheWrite
    pair.recordedUsd += row.cost
    pairs.set(key, pair)
  }
  const modelReport = {
    totals: {
      tokens: models.reduce((sum, group) => sum + group.tokens, 0),
      recordedUsd: models.reduce((sum, group) => sum + group.recordedUsd, 0),
    },
    groups: models.map((group, index) => ({
      key: chart.models[index].key,
      name: chart.models[index].id,
      ...group,
    })),
  }
  const agentReport = {
    totals: {
      tokens: agents.reduce((sum, group) => sum + group.tokens, 0),
      recordedUsd: agents.reduce((sum, group) => sum + group.recordedUsd, 0),
    },
    groups: agents.map((group, index) => ({
      key: chart.agents[index].name,
      name: chart.agents[index].name,
      ...group,
    })),
  }
  return {
    chart,
    model: modelReport,
    agent: agentReport,
    modelAgents: [...pairs.values()],
    omitted: null,
  }
}

render(
  () => (
    <UsageView
      api={api}
      group={group}
      machine={params.get("machine") ?? undefined}
      now={isFake ? () => CAST_NOW : undefined}
      standalone={standalone}
      standaloneTotals={standalone ? standaloneTotals : undefined}
    />
  ),
  document.getElementById("root") as HTMLElement,
)
