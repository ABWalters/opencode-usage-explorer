// Serves the RPC methods from the real OpenCode database, read-only, for the browser preview.
// Run with: bun preview/serve.ts   (a path argument picks the database; PORT overrides 5192)
import { resolveConfig } from "../src/server/options.ts"
import { createUsage } from "../src/server/usage.ts"
import type { CallsRequest, ToolCallsRequest } from "../src/wire/tools.ts"
import type { SessionDayRequest, SessionRequest } from "../src/wire/session.ts"
import type { SessionsRequest } from "../src/wire/sessions.ts"
import type { TotalsRequest } from "../src/wire/totals.ts"
import type { ApiPricingRequest } from "../src/wire/api-pricing.ts"

// No model list outside the host, so listed rates are empty and the fallback prices apply.
const config = resolveConfig({ database: process.argv[2] })
const usage = createUsage({ ...config, listModels: async () => [] })

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" }

Bun.serve({
  hostname: process.env.HOST ?? "127.0.0.1",
  port: Number(process.env.PORT ?? 5192),
  async fetch(req) {
    if (req.method === "OPTIONS") {
      return new Response(null, { headers: cors })
    }
    const { pathname } = new URL(req.url)
    const body: unknown = await req.json().catch(() => ({}))
    const started = performance.now()
    try {
      const result =
        pathname === "/totals"
          ? await usage.totals(body as TotalsRequest)
          : pathname === "/apiPricing"
            ? await usage.apiPricing(body as ApiPricingRequest)
            : pathname === "/sessions"
              ? await usage.sessions(body as SessionsRequest)
              : pathname === "/session"
                ? await usage.session(body as SessionRequest)
                : pathname === "/sessionDay"
                  ? await usage.sessionDay(body as SessionDayRequest)
                  : pathname === "/toolCalls"
                    ? await usage.toolCalls(body as ToolCallsRequest)
                    : pathname === "/toolCallList"
                      ? await usage.toolCallList(body as CallsRequest)
                      : undefined
      if (!result) {
        return new Response("not found", { status: 404, headers: cors })
      }
      const json = JSON.stringify(result)
      console.log(
        `${pathname} ${Math.round(performance.now() - started)} ms ${(json.length / 1024).toFixed(1)} KB`,
      )
      return new Response(json, { headers: { ...cors, "content-type": "application/json" } })
    } catch (error) {
      return new Response(String(error instanceof Error ? error.message : error), {
        status: 500,
        headers: cors,
      })
    }
  },
})
console.log(`token-usage preview API on http://localhost:${process.env.PORT ?? 5192}`)
