import type { ServerSource, ServerView } from "../src/fleet/source.ts"
import type { UsageRpc } from "../src/wire/contract.ts"
import { CONTRACT_VERSION } from "../src/wire/info.ts"
import type { CallsPage, ToolBreakdown } from "../src/wire/tools.ts"
import type { Capacity } from "../src/wire/capacity.ts"
import type { Info } from "../src/wire/info.ts"
import type { ModelInfo } from "../src/wire/shared.ts"
import type { SessionDay, SessionSummary } from "../src/wire/session.ts"
import type { SessionsData } from "../src/wire/sessions.ts"
import type { Slice, Totals } from "../src/wire/totals.ts"

export const model = (key: string): ModelInfo => {
  const [provider, id] = key.split("/")
  return { key, provider, id }
}

/** A slice of `tokens` input tokens on model index `m` at time `t`. */
export const slice = (m: number, t: number, tokens: number): Slice => ({
  m,
  a: 0,
  t,
  input: tokens,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost: tokens / 100,
})

export const totalsOf = (models: Array<string>, rows: Array<Slice>): Totals => ({
  models: models.map(model),
  agents: [{ name: "build", sessions: 1 }],
  rows,
})

export const unavailable = { type: "rpc.unavailable", message: "no usage rpc" }
export const methodMissing = { type: "rpc.method_not_found", message: "no info" }

/** `hang` is a call that never settles, like one over a dead connection. */
type Answer<T> = T | { reject: unknown } | { hang: true }

export type Fake = {
  id: string
  name?: string
  local?: boolean
  compatible?: boolean
  info?: Answer<Info>
  totals?: Answer<Totals>
  sessions?: Answer<SessionsData>
  session?: Answer<SessionSummary>
  sessionDay?: Answer<SessionDay>
  toolCalls?: Answer<ToolBreakdown>
  toolCallList?: Answer<CallsPage>
  capacity?: Answer<Capacity>
}

/** Shared machine fixtures: `hostA` is the local server, `hostB` is a remote one over ssh. */
export const hostATotals = totalsOf(["x/one"], [slice(0, 10, 5)])
export const hostBTotals = totalsOf(["x/one"], [slice(0, 20, 7)])
export const hostA: Fake = {
  id: "sidecar",
  local: true,
  info: {
    host: "host-a",
    dbKey: "a",
    contractVersion: CONTRACT_VERSION,
    fillApiPricing: false,
  },
  totals: hostATotals,
}
export const hostB: Fake = {
  id: "ssh:host-b",
  name: "host-b",
  info: {
    host: "host-b",
    dbKey: "b",
    contractVersion: CONTRACT_VERSION,
    fillApiPricing: false,
  },
  totals: hostBTotals,
}

const answer = async <T>(value: Answer<T> | undefined): Promise<T> => {
  if (typeof value === "object" && value !== null && "hang" in value) {
    return new Promise<T>(() => {})
  }
  if (typeof value === "object" && value !== null && "reject" in value) {
    throw value.reject
  }
  return value as T
}

export type Calls = Array<{ name: string; input: unknown }>

/** Fake servers by id; `set(id, undefined)` is a server the host lists but has no ref for. */
export function fakeSource(fakes: Array<Fake>) {
  const calls: Calls = []
  const views = new Map<string, Fake | undefined>(fakes.map((f) => [f.id, f]))
  const ids = fakes.map((f) => f.id)
  const view = (fake: Fake): ServerView => {
    const call =
      (
        name:
          | "info"
          | "totals"
          | "sessions"
          | "session"
          | "sessionDay"
          | "capacity"
          | "toolCalls"
          | "toolCallList",
      ) =>
      (input: unknown) => {
        calls.push({ name: `${fake.id}:${name}`, input })
        return answer<unknown>(fake[name])
      }
    return {
      id: fake.id,
      name: fake.name ?? fake.id,
      local: fake.local ?? false,
      compatible: fake.compatible ?? true,
      rpc: {
        info: call("info"),
        totals: call("totals"),
        sessions: call("sessions"),
        session: call("session"),
        sessionDay: call("sessionDay"),
        capacity: call("capacity"),
        toolCalls: call("toolCalls"),
        toolCallList: call("toolCallList"),
      } as unknown as UsageRpc,
    }
  }
  const source: ServerSource = {
    list: () => ids,
    get: (id) => {
      const fake = views.get(id)
      return fake ? view(fake) : undefined
    },
  }
  return {
    source,
    calls,
    set: (id: string, fake: Fake | undefined) => void views.set(id, fake),
  }
}
