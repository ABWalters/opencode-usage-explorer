import { rowTokens } from "../model/rows.ts"
import { UNKNOWN_AGENT } from "../model/agent-key.ts"
import type { TotalsRead } from "./db/readers/totals.ts"
import { foldTotals, totalsBucketStartFor } from "./totals.ts"
import type { TotalsRequest, Totals } from "../wire/totals.ts"
import { OTHER_KEY } from "../model/model-key.ts"
import { QUARTER } from "../shared/time.ts"

const FOLDED_AGENT_KEY = "\u0000folded-agent-other"

export type ReportGroupBy = "model" | "agent"
export type UsageReportGroup = {
  key: string
  name: string
  tokens: number
  recordedUsd: number
}
export type UsageReport = {
  totals: { tokens: number; recordedUsd: number }
  groups: Array<UsageReportGroup>
}
export type StandaloneTotals = {
  chart: Totals
  model: UsageReport
  agent: UsageReport
  omitted: { model: UsageReport; agent: UsageReport } | null
}

/** Complete report rows, aggregated before any GUI display bounds are applied. */
export function reportTotals(data: TotalsRead, groupBy: ReportGroupBy): UsageReport {
  return groupRows(data.groups, groupBy, (row) =>
    groupBy === "model" ? row.model : row.agent || UNKNOWN_AGENT,
  )
}

function groupRows(
  rows: TotalsRead["groups"],
  groupBy: ReportGroupBy,
  keyOf: (row: TotalsRead["groups"][number]) => string,
  nameOf: (key: string) => string = (key) => key,
): UsageReport {
  const grouped = new Map<string, UsageReportGroup>()
  for (const row of rows) {
    const key = keyOf(row)
    const group = grouped.get(key) ?? {
      key,
      name: nameOf(key),
      tokens: 0,
      recordedUsd: 0,
    }
    group.tokens += rowTokens(row)
    group.recordedUsd += row.cost
    grouped.set(key, group)
  }
  const groups = [...grouped.values()].sort(
    (a, b) => b.tokens - a.tokens || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  )
  return {
    totals: rows.reduce(
      (total, row) => ({
        tokens: total.tokens + rowTokens(row),
        recordedUsd: total.recordedUsd + row.cost,
      }),
      { tokens: 0, recordedUsd: 0 },
    ),
    groups,
  }
}

/** One database read feeds the bounded chart and the standalone's complete reports. */
export function standaloneTotals(data: TotalsRead, request: TotalsRequest): StandaloneTotals {
  const model = reportTotals(data, "model")
  const chart = foldTotals(data, request.tz, request.bar)
  const bucketStart = totalsBucketStartFor(request.tz, request.bar)
  const firstRetained = chart.rows[0]?.t
  const omittedRows =
    firstRetained === undefined
      ? data.groups
      : data.groups.filter((row) => bucketStart(row.q * QUARTER) < firstRetained)
  const namedModels = new Set(
    chart.models.filter((entry) => entry.key !== OTHER_KEY).map((m) => m.key),
  )
  const namedAgents = new Set(
    chart.agents.filter((entry) => entry.other !== true).map((a) => a.name),
  )
  const omitted =
    omittedRows.length === 0
      ? null
      : {
          model: groupRows(omittedRows, "model", (row) =>
            namedModels.has(row.model) ? row.model : OTHER_KEY,
          ),
          agent: groupRows(
            omittedRows,
            "agent",
            (row) => {
              const agent = row.agent || UNKNOWN_AGENT
              return namedAgents.has(agent) ? agent : FOLDED_AGENT_KEY
            },
            (key) => (key === FOLDED_AGENT_KEY ? "Other agents" : key),
          ),
        }
  return {
    chart,
    model,
    agent: reportTotals(data, "agent"),
    omitted,
  }
}
