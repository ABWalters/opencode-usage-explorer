import type { SessionDetail } from "./session-detail.ts"

export type DetailTab = "breakdown" | "drivers" | "timeline" | "tools"

export type TabState = { id: DetailTab; enabled: boolean }

/**
 * Which tabs the session detail offers, and whether each has anything to show. `breakdown` says
 * the session used more than one model or agent (see `breakdownShown`).
 */
export function detailTabs(
  d: SessionDetail,
  dayCount: number,
  breakdown: boolean,
): Array<TabState> {
  return [
    // Breakdown comes first, and only exists for a session that used more than one model or agent.
    { id: "breakdown", enabled: breakdown },
    { id: "drivers", enabled: d.tokens > 0 || d.cost > 0 },
    { id: "timeline", enabled: dayCount > 1 || d.agents.length > 1 },
    { id: "tools", enabled: d.tools.length > 0 },
  ]
}

/** The tab to show: the picked one if it has data, else the first that does. */
export function resolveTab(tabs: Array<TabState>, picked: DetailTab | null): DetailTab {
  const on = tabs.filter((t) => t.enabled)
  return on.find((t) => t.id === picked)?.id ?? on[0]?.id ?? picked ?? "drivers"
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/** The tab an arrow, Home or End key moves to, skipping tabs with no data and wrapping. */
export function tabAfterKey(
  tabs: Array<TabState>,
  current: DetailTab,
  key: string,
): DetailTab | null {
  const on = tabs.filter((t) => t.enabled)
  const i = on.findIndex((t) => t.id === current)
  if (!on.length) {
    return null
  }
  if (key === "Home") {
    return on[0].id
  }
  if (key === "End") {
    return on.at(-1)?.id ?? null
  }
  const step = STEP[key]
  if (!step) {
    return null
  }
  return on[(Math.max(i, 0) + step + on.length) % on.length].id
}
