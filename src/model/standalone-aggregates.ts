import type { GroupTotals } from "./buckets.ts"
import type { Focus } from "./model-view.ts"
import type { StandaloneTotalsResponse } from "../standalone/contract.ts"
import type { Metric } from "./unit.ts"
import { valueOf } from "./unit.ts"

type ModelAgentTotal = StandaloneTotalsResponse["modelAgents"][number]

/** Rebuild the parent display groups from the uncapped standalone aggregates. */
export function standaloneBreakdown(
  groups: Array<ModelAgentTotal>,
  focus: Focus | null,
  metric: Metric,
): {
  modelTable: Array<GroupTotals>
  agentTable: Array<GroupTotals>
  modelSum: GroupTotals
  agentSum: GroupTotals
} {
  const modelGroups = aggregate(groups, "model", (group) =>
    focus?.kind === "agent" ? group.agent === focus.index : true,
  )
  const agentGroups = aggregate(groups, "agent", (group) =>
    focus?.kind === "model" ? group.model === focus.index : true,
  )
  const sortByMetric = (rows: Array<GroupTotals>) =>
    rows.sort((a, b) => valueOf(b, metric) - valueOf(a, metric) || a.group - b.group)
  sortByMetric(modelGroups.rows)
  sortByMetric(agentGroups.rows)
  return {
    modelTable: modelGroups.rows,
    agentTable: agentGroups.rows,
    modelSum: modelGroups.sum,
    agentSum: agentGroups.sum,
  }
}

function aggregate(
  groups: Array<ModelAgentTotal>,
  dimension: "model" | "agent",
  include: (group: ModelAgentTotal) => boolean,
) {
  const totals = new Map<number, GroupTotals>()
  for (const group of groups) {
    if (!include(group)) {
      continue
    }
    const index = group[dimension]
    const total = totals.get(index) ?? {
      group: index,
      tokens: 0,
      input: 0,
      output: 0,
      cache: 0,
      cost: 0,
    }
    total.tokens += group.tokens
    total.input += group.input
    total.output += group.output
    total.cache += group.cache
    total.cost += group.recordedUsd
    totals.set(index, total)
  }
  const rows = [...totals.values()]
  const sum = rows.reduce(
    (total, row) => ({
      group: -1,
      tokens: total.tokens + row.tokens,
      input: total.input + row.input,
      output: total.output + row.output,
      cache: total.cache + row.cache,
      cost: total.cost + row.cost,
    }),
    { group: -1, tokens: 0, input: 0, output: 0, cache: 0, cost: 0 },
  )
  return { rows, sum }
}
