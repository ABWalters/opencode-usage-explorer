import type { ServerView } from "../../src/fleet/source.ts"
import type { UsageRpc } from "../../src/wire/contract.ts"
import { CONTRACT_VERSION } from "../../src/wire/info.ts"
import type { Info } from "../../src/wire/info.ts"
import type { Fixture } from "../fixtures/model.ts"
import { makeFixture } from "../fixtures.ts"
import { capacityOf } from "./capacity.ts"
import type { CapacityScenario } from "./capacity.ts"
import type { Plan, ServerSpec } from "./plans.ts"
import { sessionDayOf, sessionOf } from "./session.ts"
import { sessionsOf } from "./sessions.ts"
import { toolCallListOf, toolCallsOf } from "./tool-calls.ts"
import { totalsOf } from "./totals.ts"

/** Answers one call after the plan's delay, or rejects as a down server does. */
function respond<T>(plan: Plan, spec: ServerSpec, work: () => T): Promise<T> {
  if (spec.down) {
    return Promise.reject({ type: "rpc.unavailable", message: spec.down })
  }
  if (plan.never) {
    return new Promise<T>(() => {})
  }
  if (!plan.delay) {
    return Promise.resolve().then(work)
  }
  return new Promise<T>((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(work())
      } catch (error) {
        reject(error)
      }
    }, plan.delay)
  })
}

/** The server's ref as the fleet reads it: its id, display name and the five RPC methods. */
export function fakeServer(
  spec: ServerSpec,
  plan: Plan,
  now: number,
  capacity: CapacityScenario = "normal",
): ServerView {
  let calls = 0
  const fx: Fixture = makeFixture(now, spec.share)
  const info: Info = {
    host: spec.host,
    dbKey: `fake:${spec.host}`,
    contractVersion: CONTRACT_VERSION,
    fillApiPricing: false,
  }
  const rpc: UsageRpc = {
    info: () => respond(plan, spec, () => info),
    totals: (input) => respond(plan, spec, () => totalsOf(fx, input)),
    capacity: () =>
      capacity === "loading"
        ? new Promise(() => {})
        : respond(plan, spec, () => capacityOf(capacity, now, ++calls)),
    sessions: (req) => respond(plan, spec, () => sessionsOf(fx, req)),
    session: (req) => respond(plan, spec, () => sessionOf(fx, req)),
    sessionDay: (req) => respond(plan, spec, () => sessionDayOf(fx, req)),
    apiPricing: () =>
      respond(plan, spec, () => ({
        cost: 0,
        priced: 0,
        unpriced: 0,
        unknownRoute: 0,
        eligible: 0,
        stale: false,
      })),
    toolCalls: (req) => respond(plan, spec, () => toolCallsOf(fx, req)),
    toolCallList: (req) => respond(plan, spec, () => toolCallListOf(fx, req)),
  }
  return {
    id: spec.local ? "sidecar" : `ssh:${spec.host}`,
    name: spec.host,
    local: spec.local,
    compatible: true,
    rpc,
  }
}
