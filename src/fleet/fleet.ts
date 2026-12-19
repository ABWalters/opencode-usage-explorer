import { readCapacity } from "./capacity.ts"
import { reasonOf } from "./errors.ts"
import { probe } from "./probe.ts"
import type { Probe } from "./probe.ts"
import type { ServerSource, ServerView } from "./source.ts"
import { CALL_TIMEOUT_MS, PROBE_TIMEOUT_MS, withTimeout } from "./timeout.ts"
import type { Machine, UsageApi } from "./types.ts"

/** Runs `run`; a rejection becomes an Error carrying the text the GUI shows. */
async function settle<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw new Error(reasonOf(error), { cause: error })
  }
}

/** Keeps the first online machine of each database; offline machines are always kept. */
function dedupe(probes: Array<Probe>): Array<Machine> {
  const seen = new Set<string>()
  const machines: Array<Machine> = []
  for (const { machine, dbKey } of probes) {
    if (dbKey !== undefined) {
      if (seen.has(dbKey)) {
        continue
      }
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
  timeouts = { call: CALL_TIMEOUT_MS, probe: PROBE_TIMEOUT_MS },
): UsageApi {
  /** Servers seen as local stay local while offline, so the default survives a dropped server. */
  const localIds = new Set<string>()

  /** The listed server ids in list order. Also records which of them are local. */
  const listIds = (): ReadonlyArray<string> => {
    const ids = source.list()
    for (const id of ids) {
      if (source.get(id)?.local) {
        localIds.add(id)
      }
    }
    return ids
  }

  /** The same ids with the local ones first, each group in its own order. */
  const localFirst = (ids: ReadonlyArray<string>) => [
    ...ids.filter((id) => localIds.has(id)),
    ...ids.filter((id) => !localIds.has(id)),
  ]

  const owner = (server: string): ServerView => {
    const view = source.get(server)
    if (!view) {
      throw new Error("That machine is offline")
    }
    if (!view.compatible) {
      throw new Error("That machine has an incompatible version")
    }
    return view
  }

  /** One call on a machine; no answer within the timeout is a failure, not an endless wait. */
  const call = <T>(server: string, run: (view: ServerView) => Promise<T>) =>
    settle(async () => {
      const view = owner(server)
      return withTimeout(run(view), timeouts.call, view.name)
    })

  return {
    defaultServer() {
      const ids = listIds()
      return ids.find((id) => localIds.has(id)) ?? ids[0]
    },

    async machines() {
      const ids = localFirst(listIds())
      return dedupe(await Promise.all(ids.map((id) => probe(id, source.get(id), timeouts.probe))))
    },

    totals(server, req) {
      return call(server, (view) => view.rpc.totals(req))
    },

    capacity(force = false) {
      const views = localFirst(listIds()).flatMap((id) => {
        const view = source.get(id)
        return view?.compatible ? [view] : []
      })
      return settle(() => readCapacity(views, force, timeouts.call))
    },

    sessions(server, req) {
      return call(server, (view) => view.rpc.sessions(req))
    },

    session(server, req) {
      return call(server, (view) => view.rpc.session(req))
    },

    sessionDay(server, req) {
      return call(server, (view) => view.rpc.sessionDay(req))
    },

    apiPricing(server, req) {
      return call(server, (view) => view.rpc.apiPricing(req))
    },

    toolCalls(server, req) {
      return call(server, (view) => view.rpc.toolCalls(req))
    },

    toolCallList(server, req) {
      return call(server, (view) => view.rpc.toolCallList(req))
    },
  }
}
