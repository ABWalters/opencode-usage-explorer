import type { UsageGroup } from "../model/usage-groups.ts"
import type { Label } from "./compare-text.ts"
import type { Spec } from "./compare-view.ts"
import { zeros } from "./compare-view.ts"
import type { UsageGroupBy } from "./usage-args.ts"

/** One period's groups, with the names to show for them (session titles for tree groups). */
export type UsageSide = { groups: Array<UsageGroup>; names: Map<string, string> }

const METRICS = ["tokens", "recordedUsd"]
const LABELS: Array<Label> = [
  { id: "tokens", label: "Tokens", kind: "count" },
  { id: "recordedUsd", label: "Recorded USD", kind: "usd" },
]

/** The totals and the groups of `usage --by`. A group in one period only counts 0 in the other. */
export function usageSpecs(groupBy: UsageGroupBy, heading: string): Array<Spec<UsageSide>> {
  return [
    {
      id: "totals",
      title: "Totals",
      nameHead: "",
      layout: "measures",
      sortBy: "report",
      metrics: METRICS,
      labels: LABELS,
      empty: zeros(METRICS),
      sources: ({ groups }) => [
        {
          key: "all",
          name: "All groups",
          values: {
            tokens: groups.reduce((sum, group) => sum + group.tokens, 0),
            recordedUsd: groups.reduce((sum, group) => sum + group.cost, 0),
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
      metrics: METRICS,
      labels: LABELS,
      empty: zeros(METRICS),
      sources: ({ groups, names }) =>
        groups.map((group) => ({
          key: group.key,
          name: names.get(group.key) || group.key,
          values: { tokens: group.tokens, recordedUsd: group.cost },
        })),
    },
  ]
}
