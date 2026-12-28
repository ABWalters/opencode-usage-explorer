import { meanPrompt } from "../model/drivers-report/sums.ts"
import type { Sum } from "../model/drivers-report/sums.ts"
import type { CompareHead } from "../model/compare.ts"
import { compareLines } from "./compare-text.ts"
import type { Part } from "./compare-text.ts"
import type { DriversView } from "./drivers-command.ts"

const n = (value: number) => Math.round(value).toLocaleString("en-US")
/** A value that may be missing, such as a mean with no requests: an en dash. */
const nn = (value: number | null) => (value === null ? "–" : n(value))
/** A USD figure from the price file; without one, the figure is unknown and shows a dash. */
type Money = (value: number) => string
const usdOf =
  (priced: boolean): Money =>
  (value) =>
    priced ? `$${value.toFixed(2)}` : "–"
const share = (part: number, whole: number) =>
  whole === 0 ? "–" : `${((part / whole) * 100).toFixed(1)}%`

type Named = Sum & { name: string }

const SUM_HEAD = ["Requests", "Input", "Cache write", "Cache read", "Output+reasoning", "Est. USD"]
const sumCells = (sum: Sum, usd: Money) => [
  n(sum.requests),
  n(sum.input),
  n(sum.cacheWrite),
  n(sum.cacheRead),
  n(sum.output + sum.reasoning),
  usd(sum.usd),
]

function table(title: string, head: Array<string>, rows: Array<Array<string>>, limit: number) {
  const more = rows.length > limit ? [`(${rows.length - limit} more rows; see --limit)`] : []
  return ["", title, head.join("\t"), ...rows.slice(0, limit).map((r) => r.join("\t")), ...more]
}

const sumTable = (
  title: string,
  label: string,
  rows: Array<Named>,
  total: number,
  limit: number,
  usd: Money,
) =>
  table(
    title,
    [label, ...SUM_HEAD, "Share"],
    rows.map((r) => [r.name, ...sumCells(r, usd), share(r.usd, total)]),
    limit,
  )

function headline(view: DriversView["split"], label: "before" | "after", usd: Money) {
  const report = view?.[label]
  if (!report) {
    return []
  }
  const { total, sessions, turns } = report
  return [
    label,
    n(sessions),
    n(turns),
    n(total.requests),
    (total.requests / Math.max(1, turns)).toFixed(1),
    nn(meanPrompt(total)),
    nn(report.startingContext.median),
    usd(total.usd),
    usd(total.usd / Math.max(1, turns)),
  ]
}

function scopeName({ agent, roots, excludedDirectory }: DriversView["scope"]): string {
  return [
    agent === null ? "all agents" : `agent ${agent}`,
    roots ? "root sessions" : "root and child sessions",
    ...(excludedDirectory === null ? [] : [`not under ${excludedDirectory}`]),
  ].join(", ")
}

export function textDrivers(view: DriversView, limit: number, priced: boolean): string {
  const { total } = view
  const usd = usdOf(priced)
  const sums = (title: string, label: string, rows: Array<Named>, all: number, rowLimit: number) =>
    sumTable(title, label, rows, all, rowLimit, usd)
  const all = total.usd
  const lines = [
    `Drivers · ${view.period.from} – ${view.period.to} · ${view.period.timeZone} · ${scopeName(view.scope)}`,
    ...(view.excluded.temporaryDirectory > 0
      ? [
          `Note: ${n(view.excluded.temporaryDirectory)} sessions in system temp directories were left out; --include-temp counts them.`,
        ]
      : []),
    "Tokens are measured. USD is a list-price estimate from --prices, not a bill.",
    "Splits of a prompt into sources are estimates, except the starting context.",
    `Estimate check: the median request's estimated sources add up to ${view.estimateCoverage === null ? "–" : n(view.estimateCoverage * 100)}% of its measured prompt.`,
    "",
    `Sessions ${n(view.sessions)} · turns ${n(view.turns)} · requests ${n(total.requests)} (${n(total.unpriced)} without a price)`,
    `Input ${n(total.input)} · cache write ${n(total.cacheWrite)} · cache read ${n(total.cacheRead)} · output ${n(total.output)} · reasoning ${n(total.reasoning)}`,
    `Est. ${usd(all)}: cache read ${share(total.cacheReadUsd, all)} · cache write ${share(total.cacheWriteUsd, all)} · output ${share(total.outputUsd, all)} · uncached input ${share(total.promptUsd - total.cacheReadUsd - total.cacheWriteUsd, all)}`,
    `Mean prompt ${nn(meanPrompt(total))} tokens · starting context median ${nn(view.startingContext.median)} (${n(view.startingContext.sessions)} sessions) · compactions ${n(view.compactions.count)} (median prompt before ${nn(view.compactions.medianPromptBefore)})`,
    ...sums(
      "All agents in the period",
      "Agent",
      view.agents,
      view.agents.reduce((a, r) => a + r.usd, 0),
      limit,
    ),
    ...sums("By model", "Model", view.models, all, limit),
    ...table(
      "What the cost goes on: prompt cost by source, plus output",
      ["Source", "Prompt tokens", "Est. USD", "Share"],
      [
        ...view.sources.map((s) => ({ ...s, tokens: n(s.tokens) })),
        { source: "output and reasoning", tokens: "–", usd: total.outputUsd },
      ]
        .sort((a, b) => b.usd - a.usd)
        .map((s) => [s.source, s.tokens, usd(s.usd), share(s.usd, all)]),
      limit,
    ),
    ...table(
      "Turns by what woke the session (quiet: no tool call in the whole turn)",
      ["Wake", "Turns", "Requests", "Est. USD", "Share", "Quiet turns", "Quiet USD"],
      view.wakes.map((w) => [
        w.name,
        n(w.turns),
        n(w.requests),
        usd(w.usd),
        share(w.usd, all),
        n(w.quietTurns),
        usd(w.quietUsd),
      ]),
      limit,
    ),
    ...sums("Requests by what they did", "Class", view.classes, all, limit),
    ...sums("By prompt size", "Prompt", view.promptSizes, all, limit),
    ...sums("By request number in its session", "Request no.", view.positions, all, limit),
    ...sums("By session age at the request", "Age", view.ages, all, limit),
    ...table(
      "Cache misses (rule as in `cache`; extra USD is above a cache read, already in the totals)",
      ["Reason · gap · turn woken by", "Misses", "Re-sent tokens", "Extra USD", "Share"],
      view.misses.map((m) => [m.name, n(m.misses), n(m.resent), usd(m.usd), share(m.usd, all)]),
      limit,
    ),
    ...table(
      "Tools by tokens re-read in later prompts",
      ["Tool", "Calls", "Failed", "Result chars", "Re-read tokens", "Est. USD", "Share"],
      view.tools.map((t) => [
        t.name,
        n(t.calls),
        n(t.failed),
        n(t.resultChars),
        n(t.carriedTokens),
        usd(t.carriedUsd),
        share(t.carriedUsd, all),
      ]),
      limit,
    ),
    ...table(
      "Skills loaded",
      ["Skill", "Loads", "Chars", "Re-read tokens", "Est. USD", "Share"],
      view.skills.map((s) => [
        s.id,
        n(s.loads),
        n(s.chars),
        n(s.carriedTokens),
        usd(s.carriedUsd),
        share(s.carriedUsd, all),
      ]),
      limit,
    ),
    ...table(
      "Largest sessions",
      ["Session", "Requests", "Max prompt", "Age (h)", "Est. USD", "Share"],
      view.topSessions.map((s) => [
        s.id,
        n(s.requests),
        n(s.maxPrompt),
        s.hours.toFixed(0),
        usd(s.usd),
        share(s.usd, all),
      ]),
      limit,
    ),
    ...splitTable(view.split, usdOf(priced)),
  ]
  return `${lines.join("\n")}\n`
}

/** The before and after table for `--split`; nothing when the report has no split. */
function splitTable(split: DriversView["split"], usd: Money): Array<string> {
  if (!split) {
    return []
  }
  return table(
    `Before and after ${split.at}`,
    [
      "Side",
      "Sessions",
      "Turns",
      "Requests",
      "Requests/turn",
      "Mean prompt",
      "Median start",
      "Est. USD",
      "USD/turn",
    ],
    [headline(split, "before", usd), headline(split, "after", usd)],
    2,
  )
}

/**
 * The text view of `drivers --vs`: the scope and the periods, then the tables side by side, then
 * the `--split` table when it was asked for, then the notes and the two measurement notes.
 */
export function textDriversCompare(
  view: Pick<DriversView, "scope" | "split">,
  compare: { head: CompareHead; parts: Array<Part> },
  notes: Array<string>,
  limit: number,
  priced: boolean,
): string {
  const lines = compareLines({
    heading: [`Drivers · ${scopeName(view.scope)}`],
    head: compare.head,
    parts: compare.parts,
    limit,
    notes,
  })
  const measured = [
    "Tokens are measured. USD is a list-price estimate from --prices, not a bill.",
    "Splits of a prompt into sources are estimates, except the starting context.",
  ]
  const tail = measured.map((note) => `Note: ${note}`)
  return `${[...lines, ...splitTable(view.split, usdOf(priced)), ...tail].join("\n")}\n`
}
