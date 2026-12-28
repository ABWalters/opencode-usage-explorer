import type { compareAgents } from "../model/drivers-report/agents.ts"
import type { buildDriversReport } from "../model/drivers-report/report.ts"
import { meanPrompt } from "../model/drivers-report/sums.ts"
import type { Sum } from "../model/drivers-report/sums.ts"
import type { Label } from "./compare-text.ts"
import type { Spec } from "./compare-view.ts"
import { zeros } from "./compare-view.ts"

/** One period's drivers report, and its agent totals. */
export type DriversSide = {
  report: ReturnType<typeof buildDriversReport>
  agents: ReturnType<typeof compareAgents>
}

const SUM_METRICS = ["requests", "usd", "input", "cacheRead", "cacheWrite", "output", "unpriced"]

const LABEL = {
  sessions: { id: "sessions", label: "Sessions", kind: "count" },
  turns: { id: "turns", label: "Turns", kind: "count" },
  requests: { id: "requests", label: "Requests", kind: "count" },
  usd: { id: "usd", label: "Est. USD", kind: "usd" },
  unpriced: { id: "unpriced", label: "Without a price", kind: "count" },
  meanPrompt: { id: "meanPrompt", label: "Mean prompt", kind: "count" },
  startMedian: { id: "startMedian", label: "Median start", kind: "count" },
  tokens: { id: "tokens", label: "Tokens", kind: "count" },
  calls: { id: "calls", label: "Calls", kind: "count" },
  loads: { id: "loads", label: "Loads", kind: "count" },
  carriedTokens: { id: "carriedTokens", label: "Re-read tokens", kind: "count" },
} satisfies Record<string, Label>

/** The Sum fields every request-level table shares, read as plain values. */
const sumValues = (sum: Sum) => ({
  requests: sum.requests,
  usd: sum.usd,
  input: sum.input,
  cacheRead: sum.cacheRead,
  cacheWrite: sum.cacheWrite,
  output: sum.output,
  unpriced: sum.unpriced,
})

const TOTAL_METRICS = [
  "sessions",
  "turns",
  "requests",
  "usd",
  "unpriced",
  "input",
  "cacheRead",
  "cacheWrite",
  "output",
  "meanPrompt",
  "startMedian",
]

/**
 * The drivers tables a comparison shows. Each table is ordered as the single-period report orders
 * it: by USD where that report sorts by USD, by re-read tokens for tools and skills, and in the
 * report's own order for the totals. Cache misses and the prompt-size, position and age bands are
 * left out: they are single-period views.
 */
export const driversSpecs: Array<Spec<DriversSide>> = [
  {
    id: "totals",
    title: "Totals",
    nameHead: "",
    layout: "measures",
    sortBy: "report",
    metrics: TOTAL_METRICS,
    labels: [
      LABEL.sessions,
      LABEL.turns,
      LABEL.requests,
      LABEL.usd,
      LABEL.unpriced,
      LABEL.meanPrompt,
      LABEL.startMedian,
    ],
    empty: zeros(TOTAL_METRICS),
    sources: ({ report }) => [
      {
        key: "all",
        name: "All requests",
        values: {
          sessions: report.sessions,
          turns: report.turns,
          ...sumValues(report.total),
          meanPrompt: meanPrompt(report.total),
          startMedian: report.startingContext.median,
        },
      },
    ],
  },
  {
    id: "agents",
    title: "All agents in the period",
    nameHead: "Agent",
    layout: "rows",
    sortBy: "usd",
    metrics: SUM_METRICS,
    labels: [LABEL.requests, LABEL.usd],
    empty: zeros(SUM_METRICS),
    sources: ({ agents }) =>
      agents.map((row) => ({ key: row.name, name: row.name, values: sumValues(row) })),
  },
  {
    id: "models",
    title: "By model",
    nameHead: "Model",
    layout: "rows",
    sortBy: "usd",
    metrics: SUM_METRICS,
    labels: [LABEL.requests, LABEL.usd],
    empty: zeros(SUM_METRICS),
    sources: ({ report }) =>
      report.models.map((row) => ({ key: row.name, name: row.name, values: sumValues(row) })),
  },
  {
    id: "wakes",
    title: "Turns by what woke the session",
    nameHead: "Wake",
    layout: "rows",
    sortBy: "usd",
    metrics: ["turns", "quietTurns", "requests", "usd"],
    labels: [LABEL.turns, LABEL.usd],
    empty: zeros(["turns", "quietTurns", "requests", "usd"]),
    sources: ({ report }) =>
      report.wakes.map((row) => ({
        key: row.name,
        name: row.name,
        values: {
          turns: row.turns,
          quietTurns: row.quietTurns,
          requests: row.requests,
          usd: row.usd,
        },
      })),
  },
  {
    id: "classes",
    title: "Requests by what they did",
    nameHead: "Class",
    layout: "rows",
    sortBy: "usd",
    metrics: SUM_METRICS,
    labels: [LABEL.requests, LABEL.usd],
    empty: zeros(SUM_METRICS),
    sources: ({ report }) =>
      report.classes.map((row) => ({ key: row.name, name: row.name, values: sumValues(row) })),
  },
  {
    id: "sources",
    title: "Prompt cost by source",
    nameHead: "Source",
    layout: "rows",
    sortBy: "usd",
    metrics: ["tokens", "usd", "requests"],
    labels: [LABEL.tokens, LABEL.usd],
    empty: zeros(["tokens", "usd", "requests"]),
    sources: ({ report }) =>
      report.sources.map((row) => ({
        key: row.source,
        name: row.source,
        values: { tokens: row.tokens, usd: row.usd, requests: row.requests },
      })),
  },
  {
    id: "tools",
    title: "Tools by tokens re-read in later prompts",
    nameHead: "Tool",
    layout: "rows",
    sortBy: "carriedTokens",
    metrics: ["calls", "failed", "resultChars", "carriedTokens", "carriedUsd"],
    labels: [LABEL.calls, LABEL.carriedTokens],
    empty: zeros(["calls", "failed", "resultChars", "carriedTokens", "carriedUsd"]),
    sources: ({ report }) =>
      report.tools.map((row) => ({
        key: row.name,
        name: row.name,
        values: {
          calls: row.calls,
          failed: row.failed,
          resultChars: row.resultChars,
          carriedTokens: row.carriedTokens,
          carriedUsd: row.carriedUsd,
        },
      })),
  },
  {
    id: "skills",
    title: "Skills loaded",
    nameHead: "Skill",
    layout: "rows",
    sortBy: "carriedTokens",
    metrics: ["loads", "chars", "carriedTokens", "carriedUsd"],
    labels: [LABEL.loads, LABEL.carriedTokens],
    empty: zeros(["loads", "chars", "carriedTokens", "carriedUsd"]),
    sources: ({ report }) =>
      report.skills.map((row) => ({
        key: row.id,
        name: row.id,
        values: {
          loads: row.loads,
          chars: row.chars,
          carriedTokens: row.carriedTokens,
          carriedUsd: row.carriedUsd,
        },
      })),
  },
]

/**
 * What each period's cost leaves out: the requests with no list price. Their cost is missing from
 * USD, not zero, so the count is stated for both periods.
 */
export function driversNotes(a: DriversSide, b: DriversSide): Array<string> {
  const count = (side: DriversSide) => side.report.total.unpriced.toLocaleString("en-US")
  return [
    `A: ${count(a)} requests have no list price, so they add nothing to USD.`,
    `B: ${count(b)} requests have no list price, so they add nothing to USD.`,
  ]
}

/**
 * The specs for a report with no prices: every USD figure is unknown, so it shows a dash in the
 * comparison, not $0.00, including the values a period without the row has.
 */
export function withoutUsd(specs: Array<Spec<DriversSide>>): Array<Spec<DriversSide>> {
  return specs.map((spec) => ({
    ...spec,
    empty: { ...spec.empty, usd: null },
    sources: (side) =>
      spec.sources(side).map((source) => ({ ...source, values: { ...source.values, usd: null } })),
  }))
}
