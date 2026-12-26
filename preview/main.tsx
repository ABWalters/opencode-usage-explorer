import { render } from "solid-js/web"
import type { UsageApi } from "../src/fleet/types.ts"
import { UsageView } from "../src/gui/panel.tsx"
import "../src/gui/styles/index.css"
import { GROUPS } from "../src/model/group.ts"
import { createFakeApi } from "./fake.ts"
import type { CapacityScenario } from "./fake.ts"
import { CAST_NOW } from "./fixtures/cast.ts"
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
const pricingEnabled = pricingMode === "partial" || pricingMode === "unavailable"
const previewPricing = async () => {
  const delay = Number(params.get("pricingDelay") ?? 0)
  if (delay > 0) {
    await new Promise((resolve) => {
      setTimeout(resolve, delay)
    })
  }
  return pricingMode === "partial"
    ? {
        cost: 1.24,
        priced: 8,
        unpriced: 2,
        unknownRoute: 3,
        eligible: 10,
        stale: params.get("pricingStale") === "1",
        fetchedAt: params.get("pricingStale") === "1" ? CAST_NOW - 86_400_000 * 10 : CAST_NOW,
      }
    : {
        cost: 0,
        priced: 0,
        unpriced: 2,
        unknownRoute: 3,
        eligible: 5,
        stale: false,
      }
}
const api: UsageApi = {
  ...baseApi,
  machines: async () =>
    (await baseApi.machines()).map((machine) => ({
      ...machine,
      fillApiPricing: pricingEnabled,
    })),
  apiPricing: () => previewPricing(),
}

// ?group=model|session opens that grouping first.
const group = GROUPS.find((g) => g === params.get("group"))

render(
  () => (
    <UsageView
      api={api}
      group={group}
      machine={params.get("machine") ?? undefined}
      now={isFake ? () => CAST_NOW : undefined}
    />
  ),
  document.getElementById("root") as HTMLElement,
)
