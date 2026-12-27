import type { UsageGroup } from "../model/usage-groups.ts"
import type { Label } from "./compare-text.ts"
import type { ApiEstimate } from "./api-estimates.ts"
import type { Spec } from "./compare-view.ts"
import { zeros } from "./compare-view.ts"
import type { UsageGroupBy } from "./usage-args.ts"

/** The API-price estimate of one period: for the whole period and for each group that has one. */
export type SideEstimates = { total: ApiEstimate; byKey: Map<string, ApiEstimate> }

/** One period's groups, with the names to show for them (session titles for tree groups). */
export type UsageSide = {
  groups: Array<UsageGroup>
  names: Map<string, string>
  /** Present with `--api-pricing`. */
  estimates?: SideEstimates
}

const METRICS = ["tokens", "recordedUsd"]
const LABELS: Array<Label> = [
  { id: "tokens", label: "Tokens", kind: "count" },
  { id: "recordedUsd", label: "Recorded USD", kind: "usd" },
]
const API_METRIC = "apiUsd"
const API_LABEL: Label = { id: API_METRIC, label: "API-price USD", kind: "usd" }

/**
 * The totals and the groups of `usage --by`. A group in one period only counts 0 in the other. With
 * `--api-pricing` each table also has the API-price estimate, where the grouping has one; an
 * estimate that could not be priced counts as 0 in the comparison.
 */
export function usageSpecs(
  groupBy: UsageGroupBy,
  heading: string,
  withApi: boolean,
): Array<Spec<UsageSide>> {
  const metrics = withApi ? [...METRICS, API_METRIC] : METRICS
  const labels = withApi ? [...LABELS, API_LABEL] : LABELS
  const apiOf = (value: number | undefined) => ({ [API_METRIC]: value ?? 0 })
  return [
    {
      id: "totals",
      title: "Totals",
      nameHead: "",
      layout: "measures",
      sortBy: "report",
      metrics,
      labels,
      empty: zeros(metrics),
      sources: ({ groups, estimates }) => [
        {
          key: "all",
          name: "All groups",
          values: {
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
      metrics,
      labels,
      empty: zeros(metrics),
      sources: ({ groups, names, estimates }) =>
        groups.map((group) => ({
          key: group.key,
          name: names.get(group.key) || group.key,
          values: {
            tokens: group.tokens,
            recordedUsd: group.cost,
            ...(withApi ? apiOf(estimates?.byKey.get(group.key)?.usd) : {}),
          },
        })),
    },
  ]
}
