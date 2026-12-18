import type { DetailTab } from "../../model/detail-tabs.ts"

export const TAB_LABEL: Record<DetailTab, string> = {
  breakdown: "Breakdown",
  drivers: "Cost drivers",
  timeline: "Timeline",
  tools: "Tool calls",
}

/** The tooltip on a tab with nothing to show. */
export const emptyTabTitle = (tab: DetailTab) =>
  tab === "breakdown"
    ? "This session used one model and one agent"
    : `No ${TAB_LABEL[tab].toLowerCase()} in this session`
