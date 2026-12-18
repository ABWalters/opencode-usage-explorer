import { createFleet } from "../src/fleet/fleet.ts"
import type { ServerSource, ServerView } from "../src/fleet/source.ts"
import type { UsageApi } from "../src/fleet/types.ts"
import type { CapacityScenario } from "./fake/capacity.ts"
import { CAST_NOW } from "./fixtures/cast.ts"
import { PLANS } from "./fake/plans.ts"
import type { Scenario } from "./fake/plans.ts"
import { fakeServer } from "./fake/server.ts"

export type { CapacityScenario } from "./fake/capacity.ts"
export type { Scenario } from "./fake/plans.ts"

/**
 * An in-memory stand-in for the host's servers, for previewing the view without OpenCode's database.
 * Each listed server answers from its own share of the synthetic cast through the same fleet the GUI uses; the
 * answers follow the same rules as `src/server/` (ranges, model filter, ranking, bucketing).
 * `now` pins the clock the cast is written against (default: 16 Dec 2026, 15:30, the Storyboard's). `capacity` is how
 * every server answers the plan limits (default: normal).
 */
export function createFakeApi(
  scenario: Scenario,
  opts: { now?: number; capacity?: CapacityScenario } = {},
): UsageApi {
  const now = opts.now ?? CAST_NOW
  const plan = PLANS[scenario]
  const views = new Map<string, ServerView>()
  for (const spec of plan.servers) {
    const view = fakeServer(spec, plan, now, opts.capacity)
    views.set(view.id, view)
  }
  const source: ServerSource = {
    list: () => [...views.keys()],
    get: (id) => views.get(id),
  }
  return createFleet(source)
}
