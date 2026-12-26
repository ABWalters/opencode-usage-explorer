import { createEffect, createMemo, createSignal, on } from "solid-js"
import type { Accessor } from "solid-js"
import { rangeBoundsForPeriod } from "../../model/range.ts"
import type { Range } from "../../model/range.ts"
import type { ModelInfo } from "../../wire/shared.ts"
import type { ApiPricingRequest } from "../../wire/api-pricing.ts"
import type { UsageApi } from "../../fleet/types.ts"
import type {
  StandaloneTotalsRequest,
  StandaloneTotalsResponse,
} from "../../standalone/contract.ts"
import { pickServer } from "./machines.ts"
import { createSchedule } from "./refresh.ts"
import type { ScheduleOptions } from "./refresh.ts"
import { createUi } from "./ui.ts"
import type { GroupBy } from "../../model/group.ts"
import { useCapacity } from "./use-capacity.ts"
import { useMachines } from "./use-machines.ts"
import { useSessions } from "./use-sessions.ts"
import { useTotals } from "./use-totals.ts"
import { useApiPricing } from "./use-api-pricing.ts"

export type UsageOptions = ScheduleOptions & {
  api: UsageApi
  /** The grouping on first mount; the header switches it afterwards. Defaults to Model. */
  group?: GroupBy
  /** The machine (server id) on first mount; the selector switches it afterwards. Defaults to local. */
  machine?: string
  /** The clock (ms) the period and plan limits are read against. Defaults to the real clock; the preview pins it. */
  now?: () => number
  /** A local standalone host: no plan-limit reads or machine controls. */
  standalone?: boolean
  /** Standalone-only extension that supplies exact reports alongside bounded chart data. */
  standaloneTotals?: (request: StandaloneTotalsRequest) => Promise<StandaloneTotalsResponse>
}

/**
 * Composes the usage state. The only module handed a `UsageApi`: it passes each request on to the
 * state that needs it, and nothing else reads the API. `group` and `machine` are read
 * once, at mount. Plan limits load on their own schedule: the machine does not matter to them.
 * Every refresh probes the machines, then loads the selected one's Totals for the period on
 * screen; choosing or stepping to another period loads just that period's Totals.
 */
export function useUsage(options: UsageOptions) {
  const { api } = options
  const ui = createUi(options.group)
  const [chosen, setChosen] = createSignal<string | undefined>(options.machine)
  const fleet = useMachines(() => api.machines())
  const selected = createMemo(() => pickServer(chosen(), fleet.machines(), api.defaultServer()))
  const machine = createMemo(() => fleet.machines().find((m) => m.server === selected()))
  /**
   * The selected machine, when the host says it is offline and there is a selector to leave it by:
   * nothing is requested from it. A lone machine keeps the plain load-error flow.
   */
  const offline = createMemo(() =>
    fleet.machines().length > 1 && machine()?.online === false ? machine() : undefined,
  )
  const loadable = createMemo(() => selected() !== undefined && !offline())
  const totals = useTotals()
  const clock = options.now ?? Date.now
  const capacity = useCapacity(api, {
    visible: options.visible,
    refreshMs: options.refreshMs,
    now: clock,
    enabled: !options.standalone,
  })

  /** One Totals read for the picked period: never more than 30 days (see `rangeFor`). */
  const loadTotals = () => {
    const server = selected()
    if (server === undefined || !loadable()) {
      return
    }
    const period = ui.period()
    const now = clock()
    const { start, end, bar } = rangeBoundsForPeriod(period, now)
    totals.start(period, now, async (tz) => {
      const request = { tz, from: start, to: end, bar }
      if (!options.standaloneTotals) {
        return api.totals(server, request)
      }
      const standaloneTotals = await options.standaloneTotals(request)
      return { ...standaloneTotals.chart, standalone: standaloneTotals }
    })
  }

  // The server the shown data belongs to. A change of machine clears the data and the model pick.
  let scope: string | undefined
  const refresh = () => {
    fleet.probe()
    const server = selected()
    if (server !== scope) {
      scope = server
      totals.reset()
      ui.setFocus(null)
      ui.setDay(null)
    }
    loadTotals()
  }
  createSchedule(
    {
      visible: options.visible,
      refreshMs: options.refreshMs,
      refreshOn: () => [options.refreshOn?.(), selected(), loadable()],
    },
    refresh,
    () => {
      totals.cancel()
      fleet.cancel()
    },
  )

  createEffect(on(ui.period, () => options.visible?.() !== false && loadTotals(), { defer: true }))

  /** The Group by Session state, made only while that grouping is on screen. */
  const sessions = (models: Accessor<Array<ModelInfo>>, range: Accessor<Range>) => {
    // Body mounts only once a server has answered, so the selection is always set here.
    const server = selected() ?? ""
    return useSessions(
      {
        list: (req) => api.sessions(server, req),
        detail: (req) => api.session(server, req),
        day: (req) => api.sessionDay(server, req),
        toolCalls: (req) => api.toolCalls(server, req),
        toolCallList: (req) => api.toolCallList(server, req),
      },
      {
        models,
        range,
        metric: ui.metric,
        narrow: ui.narrow,
        refreshed: () => totals.data()?.now,
      },
    )
  }
  return {
    ui,
    totals,
    capacity,
    sessions,
    machines: fleet.machines,
    now: clock,
    selected,
    standaloneTotals: options.standaloneTotals,
    fillApiPricing: () => machine()?.fillApiPricing === true,
    apiPricing: (request: Accessor<ApiPricingRequest | undefined>, revision?: Accessor<number>) =>
      useApiPricing(
        () => {
          const server = selected()
          const m = machine()
          const req = request()
          return server && m?.online && m.fillApiPricing && req
            ? { server, request: req, ...(revision ? { revision: revision() } : {}) }
            : undefined
        },
        (server, req) => api.apiPricing(server, req),
      ),
    offline,
    pick: (server: string) => setChosen(server),
    retry: refresh,
  }
}

export type Usage = ReturnType<typeof useUsage>
