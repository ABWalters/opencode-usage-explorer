import { render } from "solid-js/web"
import { UsageView } from "./panel.tsx"
import type { UsageApi } from "../fleet/types.ts"
import { TokenUsageRPC } from "../wire/contract.ts"
import type { UsageRpc } from "../wire/contract.ts"
import type { StandaloneTotalsRequest } from "../standalone/contract.ts"
import { StandaloneTotalsResponse } from "../standalone/contract.ts"
import "./styles/index.css"
import "./styles/standalone.css"

const root = document.getElementById("root")
if (!root) {
  throw new Error("Usage Explorer could not start.")
}
const appRoot = root

document.title = "OpenCode Usage Explorer"
document.documentElement.dataset.colorScheme = "light"
document.documentElement.style.colorScheme = "light"
document.body.style.margin = "0"

function remoteErrorMessage(value: unknown): string | undefined {
  if (value === null || typeof value !== "object" || !("error" in value)) {
    return undefined
  }
  const error = value.error
  if (error === null || typeof error !== "object" || !("message" in error)) {
    return undefined
  }
  return typeof error.message === "string" ? error.message : undefined
}

function isPricingConfig(value: unknown): value is { fillApiPricing: boolean } {
  return (
    value !== null &&
    typeof value === "object" &&
    "fillApiPricing" in value &&
    typeof value.fillApiPricing === "boolean"
  )
}

async function request(
  method: keyof UsageRpc | "standaloneTotals",
  input: unknown,
): Promise<unknown> {
  try {
    const response = await fetch(`/api/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    })
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => undefined)
      throw new Error(
        remoteErrorMessage(body) ?? `Local service request failed (${response.status}).`,
      )
    }
    const body: unknown = await response.json()
    return body
  } catch (error) {
    if (error instanceof Error && !(error instanceof TypeError)) {
      throw error
    }
    throw new Error(
      "The local Usage Explorer service is unavailable. Restart `usage-explorer serve` and select Refresh.",
      { cause: error },
    )
  }
}

async function start() {
  try {
    const response = await fetch("/api/config", { cache: "no-store" })
    if (!response.ok) {
      throw new Error()
    }
    const config: unknown = await response.json()
    if (!isPricingConfig(config)) {
      throw new Error()
    }
    const fillApiPricing = config.fillApiPricing
    const server = "local"
    const api: UsageApi = {
      defaultServer: () => server,
      machines: async () => [{ server, name: "This machine", online: true, fillApiPricing }],
      capacity: async () => ({ now: Date.now(), providers: [] }),
      totals: (_id, input) =>
        request("totals", input).then((body) => TokenUsageRPC.methods.totals.output.parse(body)),
      sessions: (_id, input) =>
        request("sessions", input).then((body) =>
          TokenUsageRPC.methods.sessions.output.parse(body),
        ),
      session: (_id, input) =>
        request("session", input).then((body) => TokenUsageRPC.methods.session.output.parse(body)),
      sessionDay: (_id, input) =>
        request("sessionDay", input).then((body) =>
          TokenUsageRPC.methods.sessionDay.output.parse(body),
        ),
      apiPricing: (_id, input) =>
        request("apiPricing", input).then((body) =>
          TokenUsageRPC.methods.apiPricing.output.parse(body),
        ),
      toolCalls: (_id, input) =>
        request("toolCalls", input).then((body) =>
          TokenUsageRPC.methods.toolCalls.output.parse(body),
        ),
      toolCallList: (_id, input) =>
        request("toolCallList", input).then((body) =>
          TokenUsageRPC.methods.toolCallList.output.parse(body),
        ),
    }
    const standaloneTotals = async (input: StandaloneTotalsRequest) =>
      StandaloneTotalsResponse.parse(await request("standaloneTotals", input))
    render(
      () => (
        <div class="standalone-shell">
          <UsageView api={api} standalone standaloneTotals={standaloneTotals} />
        </div>
      ),
      appRoot,
    )
  } catch {
    appRoot.replaceChildren()
    const notice = document.createElement("p")
    notice.textContent =
      "Could not connect to the local Usage Explorer service. Start `usage-explorer serve` and reload this page."
    notice.style.cssText =
      "max-width:760px;margin:48px auto;padding:0 24px;color:#55555f;font:14px/1.5 system-ui,sans-serif"
    appRoot.append(notice)
  }
}

void start()
