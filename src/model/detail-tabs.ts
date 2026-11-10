import type { SessionDetail } from "./session-detail.ts"

export type DetailTab = "drivers" | "timeline" | "tools"

export type TabState = { id: DetailTab; label: string; enabled: boolean }

/** Which tabs the session detail offers, and whether each has anything to show. */
export function detailTabs(d: SessionDetail, dayCount: number): TabState[] {
  return [
    { id: "drivers", label: "Cost drivers", enabled: d.tokens > 0 || d.cost > 0 },
    { id: "timeline", label: "Timeline", enabled: dayCount > 1 || d.agents.length > 1 },
    { id: "tools", label: "Tool calls", enabled: d.tools.length > 0 },
  ]
}

/** The tab to show: the wanted one if it has data, else the first that does. */
export function resolveTab(tabs: TabState[], wanted: DetailTab): DetailTab {
  const on = tabs.filter((t) => t.enabled)
  return on.find((t) => t.id === wanted)?.id ?? on[0]?.id ?? wanted
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/** The tab an arrow, Home or End key moves to, skipping tabs with no data and wrapping. */
export function tabAfterKey(tabs: TabState[], current: DetailTab, key: string): DetailTab | null {
  const on = tabs.filter((t) => t.enabled)
  const i = on.findIndex((t) => t.id === current)
  if (!on.length) return null
  if (key === "Home") return on[0].id
  if (key === "End") return on[on.length - 1].id
  const step = STEP[key]
  if (!step) return null
  return on[(Math.max(i, 0) + step + on.length) % on.length].id
}
