import type { UsageApi } from "../gui/api.ts"
import type { CallsPage, CallsRequest, ToolBreakdown, ToolCallsRequest } from "../tool-types.ts"
import type {
  Capacity,
  SessionDay,
  SessionDayRequest,
  SessionRequest,
  SessionSummary,
  SessionsData,
  SessionsRequest,
  Totals,
} from "../types.ts"
import { readCapacity } from "./capacity.ts"
import { isInvalidInput, reasonOf } from "./errors.ts"
import { type Probe, probe } from "./probe.ts"
import type { ServerSource, ServerView } from "./source.ts"
import { CALL_TIMEOUT_MS, PROBE_TIMEOUT_MS, withTimeout } from "./timeout.ts"
import type { Machine } from "./types.ts"

/** A legacy server validates input strictly and rejects `now`: retry with `tz` only (its own clock). */
async function fetchTotals(view: ServerView, tz: string, now: number): Promise<Totals> {
  try {
    return (await view.rpc.totals({ tz, now })) as Totals
  } catch (error) {
    if (!isInvalidInput(error)) throw error
    return (await view.rpc.totals({ tz })) as Totals
  }
}

/** Keeps the first online machine of each database; offline machines are always kept. */
function dedupe(probes: Probe[]): Machine[] {
  const seen = new Set<string>()
  const machines: Machine[] = []
  for (const { machine, dbKey } of probes) {
    if (dbKey !== undefined) {
      if (seen.has(dbKey)) continue
      seen.add(dbKey)
    }
    machines.push(machine)
  }
  return machines
}

/**
 * The one data seam over the host's servers. Every request names the server it goes to, so a
 * panel that shows one machine asks only that machine. The exception is plan limits, which
 * belong to the accounts (see `readCapacity`).
 */
export function createFleet(
  source: ServerSource,
  clock: () => number = Date.now,
  timeouts = { call: CALL_TIMEOUT_MS, probe: PROBE_TIMEOUT_MS },
): UsageApi {
  /** Servers seen as local stay local while offline, so the default survives a dropped server. */
  const localIds = new Set<string>()

  /** The listed server ids, local ones first and in list order; remembers which are local. */
  const listed = () => {
    const ids = source.list()
    for (const id of ids) if (source.get(id)?.local) localIds.add(id)
    return ids
  }

  const owner = (server: string): ServerView => {
    const view = source.get(server)
    if (!view?.compatible) throw new Error("That machine is offline")
    return view
  }

  /** Runs `run`; a rejection becomes an Error carrying the text the GUI shows. */
  const settle = async <T>(run: () => Promise<unknown>): Promise<T> => {
    try {
      return (await run()) as T
    } catch (error) {
      throw new Error(reasonOf(error))
    }
  }

  /** One call on a machine; no answer within the timeout is a failure, not an endless wait. */
  const call = <T>(server: string, run: (view: ServerView) => Promise<unknown>) =>
    settle<T>(async () => {
      const view = owner(server)
      return withTimeout(run(view), timeouts.call, view.name)
    })

  return {
    defaultServer() {
      const ids = listed()
      return ids.find((id) => localIds.has(id)) ?? ids[0]
    },

    async machines() {
      const ids = listed()
      const ordered = [
        ...ids.filter((id) => localIds.has(id)),
        ...ids.filter((id) => !localIds.has(id)),
      ]
      return dedupe(
        await Promise.all(ordered.map((id) => probe(id, source.get(id), timeouts.probe))),
      )
    },

    totals(server, tz) {
      const now = clock()
      return call<Totals>(server, (view) => fetchTotals(view, tz, now))
    },

    capacity(force = false) {
      const ids = listed()
      const ordered = [
        ...ids.filter((id) => localIds.has(id)),
        ...ids.filter((id) => !localIds.has(id)),
      ]
      const views = ordered.flatMap((id) => {
        const view = source.get(id)
        return view?.compatible ? [view] : []
      })
      return settle<Capacity>(() => readCapacity(views, force, timeouts.call))
    },

    sessions(server: string, req: SessionsRequest) {
      return call<SessionsData>(server, (view) => view.rpc.sessions(req))
    },

    session(server: string, req: SessionRequest) {
      return call<SessionSummary>(server, (view) => view.rpc.session(req))
    },

    sessionDay(server: string, req: SessionDayRequest) {
      return call<SessionDay>(server, (view) => view.rpc.sessionDay(req))
    },

    toolCalls(server: string, req: ToolCallsRequest) {
      return call<ToolBreakdown>(server, (view) => view.rpc.toolCalls(req))
    },

    toolCallList(server: string, req: CallsRequest) {
      return call<CallsPage>(server, (view) => view.rpc.toolCallList(req))
    },
  }
}
