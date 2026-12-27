import { headNotes } from "../model/compare.ts"
import type { CompareHead, Delta, Row, Section, Span } from "../model/compare.ts"
import { formatRecordedUsd } from "./usd.ts"

type MetricKind = "count" | "usd" | "share"

export type Label = { id: string; label: string; kind: MetricKind }

/**
 * One table of the text view. `rows` lays out one line per row, with A, B, change and % for each
 * label. `measures` lays out one line per label, for a section with a single row.
 */
export type Part = {
  section: Section
  title: string
  nameHead: string
  labels: Array<Label>
  layout: "rows" | "measures"
}

const NO_DELTA: Delta = { a: null, b: null, change: null, percent: null }

const count = (value: number) => Math.round(value).toLocaleString("en-US")

/** A value in its unit. A missing value is an en dash. */
function show(kind: MetricKind, value: number | null): string {
  if (value === null) {
    return "–"
  }
  if (kind === "usd") {
    return formatRecordedUsd(value)
  }
  return kind === "share" ? `${(value * 100).toFixed(1)}%` : count(value)
}

/** A change with its sign. A share changes by percentage points. */
function signed(kind: MetricKind, value: number | null): string {
  if (value === null) {
    return "–"
  }
  const sign = value > 0 ? "+" : value < 0 ? "-" : ""
  const size = Math.abs(value)
  return kind === "share" ? `${sign}${(size * 100).toFixed(1)} pts` : `${sign}${show(kind, size)}`
}

/** The percent change, or why there is none: a row in one period only is new or gone. */
function percentText(row: Row, delta: Delta): string {
  if (delta.percent !== null) {
    const sign = delta.percent > 0 ? "+" : delta.percent < 0 ? "-" : ""
    return `${sign}${Math.abs(delta.percent).toFixed(1)}%`
  }
  if (row.presence === "a-only") {
    return "new"
  }
  return row.presence === "b-only" ? "gone" : "–"
}

function nameOf(row: Row): string {
  if (row.presence === "both") {
    return row.name
  }
  return `${row.name} (${row.presence === "a-only" ? "A only" : "B only"})`
}

function rowsTable(part: Part, limit: number): Array<string> {
  const head = [
    part.nameHead,
    ...part.labels.flatMap((label) => [
      `${label.label} A`,
      `${label.label} B`,
      `${label.label} change`,
      `${label.label} %`,
    ]),
  ]
  const shown = part.section.rows.slice(0, limit).map((row) => [
    nameOf(row),
    ...part.labels.flatMap((label) => {
      const delta = row.metrics[label.id] ?? NO_DELTA
      return [
        show(label.kind, delta.a),
        show(label.kind, delta.b),
        signed(label.kind, delta.change),
        percentText(row, delta),
      ]
    }),
  ])
  if (shown.length === 0) {
    return ["", part.title, head.join("\t"), "No rows in either period."]
  }
  return ["", part.title, head.join("\t"), ...shown.map((cells) => cells.join("\t"))]
}

function measuresTable(part: Part): Array<string> {
  const row = part.section.rows[0]
  const lines = part.labels.map((label) => {
    const delta = row?.metrics[label.id] ?? NO_DELTA
    return [
      label.label,
      show(label.kind, delta.a),
      show(label.kind, delta.b),
      signed(label.kind, delta.change),
      row ? percentText(row, delta) : "–",
    ].join("\t")
  })
  return ["", part.title, ["Measure", "A", "B", "Change", "%"].join("\t"), ...lines]
}

const span = (period: Span) =>
  `${period.from} – ${period.to} (${period.days} ${period.days === 1 ? "day" : "days"}${period.partial ? ", partial" : ""})`

/**
 * The text view of a comparison: a heading, the two periods and how B is chosen, the notes the
 * periods imply, then each table, then the command's notes. A table with more rows than `limit`
 * says how many it leaves out.
 */
export function compareLines(input: {
  heading: Array<string>
  head: CompareHead
  parts: Array<Part>
  limit: number
  notes: Array<string>
}): Array<string> {
  const { head, parts, limit } = input
  const choice =
    head.vs === "previous"
      ? `B is the ${head.b.days} ${head.b.days === 1 ? "day" : "days"} just before A.`
      : "B is the range given with --vs."
  const lines = [
    ...input.heading,
    `Compare · A ${span(head.a)} · B ${span(head.b)} · ${head.a.timeZone}`,
    choice,
    "Change is A minus B. % is that change over B. A row marked A only or B only is in one period.",
    ...headNotes(head).map((note) => `Note: ${note}`),
  ]
  for (const part of parts) {
    const table = part.layout === "measures" ? measuresTable(part) : rowsTable(part, limit)
    lines.push(...table)
    const more = part.section.rows.length - limit
    if (part.layout === "rows" && more > 0) {
      lines.push(`(${more} more rows; use --limit to see more)`)
    }
  }
  for (const note of input.notes) {
    lines.push(`Note: ${note}`)
  }
  return lines
}
