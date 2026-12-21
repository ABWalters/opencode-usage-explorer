import type { LoadedTotals } from "./use-totals.ts"
import type { Focus } from "../../model/model-view.ts"
import { OTHER_KEY } from "../../model/model-key.ts"

/** Select an exact whole-period report value using the same displayed category key as the chart. */
export function selectStandaloneScope(data: LoadedTotals, focus: Focus | null) {
  const standalone = data.standalone
  if (!standalone || !focus) {
    return standalone?.model.totals
  }
  const report = focus.kind === "model" ? standalone.model : standalone.agent
  const model = focus.kind === "model" ? data.models[focus.index] : undefined
  const agent = focus.kind === "agent" ? data.agents[focus.index] : undefined
  const entry = focus.kind === "model" ? model?.key : agent?.name
  if (!entry) {
    return { tokens: 0, recordedUsd: 0 }
  }
  const isOther = focus.kind === "model" ? entry === OTHER_KEY : agent?.other === true
  if (!isOther) {
    return report.groups.find((group) => group.key === entry) ?? { tokens: 0, recordedUsd: 0 }
  }
  const named = new Set(
    focus.kind === "model"
      ? data.models.filter((item) => item.key !== OTHER_KEY).map((item) => item.key)
      : data.agents.filter((item) => item.other !== true).map((item) => item.name),
  )
  return report.groups
    .filter((group) => !named.has(group.key))
    .reduce(
      (total, group) => ({
        tokens: total.tokens + group.tokens,
        recordedUsd: total.recordedUsd + group.recordedUsd,
      }),
      { tokens: 0, recordedUsd: 0 },
    )
}
