import * as z from "zod/mini"
import { AGENT_NAMES_MAX, list, str, withinWindow } from "../wire/shared.ts"
import { Totals, TotalsRequest } from "../wire/totals.ts"

const ReportGroup = z.object({
  key: z.string(),
  name: z.string(),
  tokens: z.number(),
  recordedUsd: z.number(),
})

const UsageReport = z.object({
  totals: z.object({ tokens: z.number(), recordedUsd: z.number() }),
  groups: z.array(ReportGroup),
})

const ModelAgentTotal = z.object({
  model: z.number(),
  agent: z.number(),
  tokens: z.number(),
  input: z.number(),
  output: z.number(),
  cache: z.number(),
  recordedUsd: z.number(),
})

export const StandaloneTotalsRequest = z
  .object({
    ...TotalsRequest.shape,
    parentModelKeys: z.optional(list(str, 200)),
    parentAgentKeys: z.optional(list(str, AGENT_NAMES_MAX)),
  })
  .check(withinWindow)

export const StandaloneTotalsResponse = z.object({
  chart: Totals,
  model: UsageReport,
  agent: UsageReport,
  modelAgents: z.array(ModelAgentTotal),
  omitted: z.nullable(z.object({ model: UsageReport, agent: UsageReport })),
})

export type StandaloneTotalsRequest = z.infer<typeof StandaloneTotalsRequest>
export type StandaloneTotalsResponse = z.infer<typeof StandaloneTotalsResponse>
