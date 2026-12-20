import { BREAKDOWN_TOOLS_MAX, GROUPS_MAX } from "../../wire/tools.ts"
import type { Agg, ToolAgg, ToolBreakdown } from "../../wire/tools.ts"
import { aggregate, byMetric, split } from "./aggregate.ts"
import { shellHint } from "./hint.ts"
import type { Call } from "../../wire/tools.ts"
import { byCountThenName } from "../sort.ts"
import { SUBAGENT } from "./types.ts"

/** Groups kept per metric; the union of the three sets is at most `GROUPS_MAX`. */
const PER_METRIC = GROUPS_MAX / 3

/** A tool's totals, and its groups: the biggest by calls, time and tokens, the rest only counted. */
function toolAgg(tool: string, calls: Array<Call>): ToolAgg {
  const groups = [...split(calls, (c) => c.group)].map(([g, cs]) => aggregate(tool, g, cs))
  const kept = new Set<Agg>()
  for (const m of ["calls", "time", "tokens"] as const) {
    for (const g of [...groups].sort(byMetric(m)).slice(0, PER_METRIC)) {
      kept.add(g)
    }
  }
  return {
    ...aggregate(tool, tool, calls),
    groups: [...kept].sort(byMetric("calls")),
    groupTotal: groups.length,
  }
}

/**
 * The Tool calls tab's first screen, from all the calls of a tree: one entry per tool (subagents
 * included, the GUI separates them), with its groups. Numbers only, no individual calls.
 */
export function breakdownOf(id: string, calls: Array<Call>): ToolBreakdown {
  const ordinary = calls.filter((c) => c.tool !== "subagent")
  const tools = [...split(calls, (c) => c.tool)]
    .map(([tool, cs]) => toolAgg(tool, cs))
    .sort(
      byCountThenName(
        (t) => t.n,
        (t) => t.tool,
      ),
    )
  const visible = tools.slice(0, BREAKDOWN_TOOLS_MAX)
  const dispatch = tools.find((tool) => tool.tool === SUBAGENT)
  if (dispatch && !visible.includes(dispatch)) {
    visible[visible.length - 1] = dispatch
  }
  return {
    id,
    calls: calls.length,
    ordinary: aggregate("tools", "all", ordinary),
    toolTotal: tools.filter((tool) => tool.tool !== SUBAGENT).length,
    tools: visible,
    hint: shellHint(calls),
  }
}
