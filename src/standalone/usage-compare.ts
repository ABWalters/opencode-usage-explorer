import type { UsageGroup } from "../model/usage-groups.ts"
import { ESTIMATED_GROUPINGS } from "./api-estimates.ts"
import type { ApiEstimate } from "./api-estimates.ts"
import type { Label } from "./compare-text.ts"
import type { Spec } from "./compare-view.ts"
import type { UsageGroupBy } from "./usage-args.ts"

/**
 * The API-price estimates of one period: the whole period, and each group that was printed. A
 * group with no estimate has no entry and shows a dash.
 */
export type SideEstimates = { total: ApiEstimate; byKey: Map<string, ApiEstimate> }

/** One period's groups, with the names to show for them (session titles for tree groups). */
export type UsageSide = {
  groups: Array<UsageGroup>
  names: Map<string, string>
  /** Present with `--api-pricing`. */
  estimates?: SideEstimates
}

const METRICS = ["requests", "tokens", "recordedUsd"]
const LABELS: Array<Label> = [
  { id: "requests", label: "Requests", kind: "count" },
  { id: "tokens", label: "Tokens", kind: "count" },
  { id: "recordedUsd", label: "Recorded USD", kind: "usd" },
]
const API_METRIC = "apiUsd"
const API_LABEL: Label = { id: API_METRIC, label: "API-price USD", kind: "usd" }

/** A missing estimate is unknown (null, a dash), never $0. */
const apiOf = (usd: number | undefined) => ({ [API_METRIC]: usd ?? null })

const emptyOf = (metrics: Array<string>) =>
  Object.fromEntries(metrics.map((metric) => [metric, metric === API_METRIC ? null : 0]))

/**
 * The totals and the groups of `usage --by`. A group in one period is absent from the other, so
 * its counts are 0 there. With `--api-pricing` the totals carry the whole-period estimate. The
 * groups carry a per-group estimate only for the groupings that have one (see
 * `ESTIMATED_GROUPINGS`), so `--by project` has no API-price column.
 */
export function usageSpecs(
  groupBy: UsageGroupBy,
  heading: string,
  withApi: boolean,
): Array<Spec<UsageSide>> {
  const totalMetrics = withApi ? [...METRICS, API_METRIC] : METRICS
  const totalLabels = withApi ? [...LABELS, API_LABEL] : LABELS
  const perGroup = withApi && ESTIMATED_GROUPINGS.has(groupBy)
  const groupMetrics = perGroup ? totalMetrics : METRICS
  const groupLabels = perGroup ? totalLabels : LABELS
  return [
    {
      id: "totals",
      title: "Totals",
      nameHead: "",
      layout: "measures",
      sortBy: "report",
      metrics: totalMetrics,
      labels: totalLabels,
      empty: emptyOf(totalMetrics),
      sources: ({ groups, estimates }) => [
        {
          key: "all",
          name: "All groups",
          values: {
            requests: groups.reduce((sum, group) => sum + group.requests, 0),
            tokens: groups.reduce((sum, group) => sum + group.tokens, 0),
            recordedUsd: groups.reduce((sum, group) => sum + group.cost, 0),
            ...(withApi ? apiOf(estimates?.total.usd) : {}),
          },
        },
      ],
    },
    {
      id: "groups",
      title: `Usage by ${groupBy}`,
      nameHead: heading,
      layout: "rows",
      // The store orders groups by tokens, largest first, then by key.
      sortBy: "tokens",
      metrics: groupMetrics,
      labels: groupLabels,
      empty: emptyOf(groupMetrics),
      sources: ({ groups, names, estimates }) =>
        groups.map((group) => ({
          key: group.key,
          name: names.get(group.key) || group.key,
          values: {
            requests: group.requests,
            tokens: group.tokens,
            recordedUsd: group.cost,
            ...(perGroup ? apiOf(estimates?.byKey.get(group.key)?.usd) : {}),
          },
        })),
    },
  ]
}
