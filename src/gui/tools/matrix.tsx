import { For, Show } from "solid-js"
import { metricValue } from "../../model/tools/aggregate.ts"
import type { ToolMetric } from "../../model/tools/types.ts"
import { SUBAGENT } from "../../model/tools/types.ts"
import type { Agg, ToolBreakdown } from "../../wire/tools.ts"
import { fmtCount, fmtValue } from "../copy/tools.ts"

const metrics: Array<ToolMetric> = ["tokens", "time", "calls"]
const labels: Record<ToolMetric, string> = { tokens: "Tokens", time: "Time", calls: "Calls" }
const share = (value: number, total: number) => (total > 0 ? Math.round((value / total) * 100) : 0)
const cellValue = (a: Agg, metric: ToolMetric) => fmtValue(a, metric)

/** Whole-tree comparison. Selecting a cell sets both the measure and tool scope. */
export function Matrix(props: {
  breakdown: ToolBreakdown
  metric: ToolMetric
  tool: string
  pick: (tool: string, metric: ToolMetric) => void
}) {
  const rows = () =>
    props.breakdown.tools
      .filter((tool) => tool.tool !== SUBAGENT)
      .slice()
      .sort((a, b) => a.tool.localeCompare(b.tool))
  const total = (metric: ToolMetric) => metricValue(props.breakdown.ordinary, metric)
  return (
    <div class="tc-matrix-wrap" role="region" aria-label="Tool contribution matrix" tabIndex={0}>
      <table class="tc-matrix">
        <caption>Tool contributions</caption>
        <thead>
          <tr>
            <th scope="col">Tool</th>
            <For each={metrics}>
              {(metric) => (
                <th scope="col" classList={{ "tc-focus": props.metric === metric }}>
                  {metric === "tokens" ? "Est. result tokens" : labels[metric]}
                  <strong>
                    {metric === "tokens"
                      ? `~${fmtCount(total(metric))}`
                      : fmtValue(props.breakdown.ordinary, metric)}
                  </strong>
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={rows()}>
            {(tool) => (
              <tr>
                <th scope="row">
                  {tool.tool}
                  <Show when={tool.errors > 0}>
                    <em>{fmtCount(tool.errors)} failed</em>
                  </Show>
                </th>
                <For each={metrics}>
                  {(metric) => {
                    const amount = () => metricValue(tool, metric)
                    const denominator = () => total(metric)
                    return (
                      <td classList={{ "tc-focus": props.metric === metric }}>
                        <button
                          type="button"
                          aria-pressed={props.metric === metric && props.tool === tool.tool}
                          aria-label={`Inspect ${tool.tool} by ${labels[metric]}`}
                          onClick={() => props.pick(tool.tool, metric)}
                        >
                          <strong>{cellValue(tool, metric)}</strong>
                          <small>{share(amount(), denominator())}%</small>
                          <span class="tc-matrix-track">
                            <i style={{ width: `${share(amount(), denominator())}%` }} />
                          </span>
                        </button>
                      </td>
                    )
                  }}
                </For>
              </tr>
            )}
          </For>
        </tbody>
        {props.breakdown.toolTotal > rows().length && (
          <tfoot>
            <tr>
              <td colSpan={4}>
                Showing {fmtCount(rows().length)} of {fmtCount(props.breakdown.toolTotal)} tools;
                shares use whole-tree totals.
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
