import * as z from "zod/mini"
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

export const StandaloneTotalsRequest = TotalsRequest

export const StandaloneTotalsResponse = z.object({
  chart: Totals,
  model: UsageReport,
  agent: UsageReport,
  omitted: z.nullable(z.object({ model: UsageReport, agent: UsageReport })),
})

export type StandaloneTotalsRequest = z.infer<typeof StandaloneTotalsRequest>
export type StandaloneTotalsResponse = z.infer<typeof StandaloneTotalsResponse>
