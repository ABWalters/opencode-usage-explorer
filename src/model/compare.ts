/**
 * Compares two periods, row by row. Each row has a value of each metric in period A and in period
 * B. The change is A minus B, and the percent is that change over B. Pure data: the commands build
 * the sources from their own reports, and the text and JSON views read the sections.
 */

export type Values = Record<string, number | null>

/** One row of a command's report, with its metric values in one period. */
export type Source = { key: string; name: string; values: Values }

type Presence = "both" | "a-only" | "b-only"

/** One metric of one row. `percent` is null when B is zero or a value is missing. */
export type Delta = {
  a: number | null
  b: number | null
  change: number | null
  percent: number | null
}

export type Row = {
  key: string
  name: string
  presence: Presence
  metrics: Record<string, Delta>
}

/**
 * A table of rows. `sortBy` is the metric the rows are ordered by, largest first, or `report` when
 * the rows keep the order the single-period report gives them.
 */
export type Section = {
  id: string
  sortBy: string
  metrics: Array<string>
  rows: Array<Row>
}

/**
 * One period. `start` and `end` are the exact instants (ISO 8601, end inclusive); `from` and `to`
 * are the local dates they fall on. `partial` is true when the period's last day is not over.
 */
export type Span = {
  kind: string
  from: string
  to: string
  start: string
  end: string
  timeZone: string
  days: number
  partial: boolean
}

/** The periods being compared. `overlap` holds the local dates both periods cover, or null. */
export type CompareHead = {
  vs: "previous" | "range"
  a: Span
  b: Span
  equalLength: boolean
  overlap: { from: string; to: string } | null
}

const COMPARE_SCHEMA_VERSION = 1

/** Notes that follow from the periods themselves, the same in every command. */
export function headNotes(head: CompareHead): Array<string> {
  const notes: Array<string> = []
  for (const [label, span] of [
    ["A", head.a],
    ["B", head.b],
  ] as const) {
    if (span.partial) {
      notes.push(
        `${label} is partial: its last day, ${span.to}, is not over, so it holds only part of that day.`,
      )
    }
  }
  if (head.a.days !== head.b.days) {
    notes.push(
      `The periods differ in length (${head.a.days} and ${head.b.days} days), so counts are not like for like.`,
    )
  } else if (!head.equalLength) {
    notes.push("The periods are not treated as equal length, because one of them is partial.")
  }
  if (head.overlap !== null) {
    notes.push(
      `A and B overlap on ${head.overlap.from} – ${head.overlap.to}; those days count in both.`,
    )
  }
  return notes
}

/**
 * The `compare` block of a JSON report. The top-level fields of that report stay period A. `notes`
 * holds the notes the period headers imply, then the command's own notes.
 */
export function compareBlock(head: CompareHead, sections: Array<Section>, notes: Array<string>) {
  return {
    schemaVersion: COMPARE_SCHEMA_VERSION,
    ...head,
    notes: [...headNotes(head), ...notes],
    sections,
  }
}

function delta(a: number | null, b: number | null): Delta {
  const change = a === null || b === null ? null : a - b
  const percent = change === null || b === null || b === 0 ? null : (change / Math.abs(b)) * 100
  return { a, b, change, percent }
}

function presenceOf(inA: boolean, inB: boolean): Presence {
  if (inA && inB) {
    return "both"
  }
  return inA ? "a-only" : "b-only"
}

/**
 * The order of rows. Rows in A come first, by A's value of `sortBy` largest first, and rows only in
 * B follow, by B's value. A tie keeps the order of the source list, which is the single-period
 * report's own order, so A's rows match that report exactly. With `report`, there is no value sort.
 */
function sortRows(rows: Array<Row>, sortBy: string, a: Array<Source>, b: Array<Source>) {
  const position = new Map<string, number>()
  b.forEach((source, index) => position.set(source.key, a.length + index))
  a.forEach((source, index) => position.set(source.key, index))
  const at = (row: Row) => position.get(row.key) ?? 0
  const shown = (row: Row) =>
    (row.presence === "b-only" ? row.metrics[sortBy]?.b : row.metrics[sortBy]?.a) ?? 0
  rows.sort((p, q) => {
    const onlyB = Number(p.presence === "b-only") - Number(q.presence === "b-only")
    const value = sortBy === "report" ? 0 : shown(q) - shown(p)
    return onlyB || value || at(p) - at(q)
  })
}

/**
 * One section. A row that exists in only one period takes `empty` for the other side: counts are
 * 0, and a median is null. Rows are matched across periods by key only.
 */
export function diffSection(input: {
  id: string
  sortBy: string
  metrics: Array<string>
  a: Array<Source>
  b: Array<Source>
  empty: Values
}): Section {
  const { id, sortBy, metrics, a, b, empty } = input
  const left = new Map(a.map((source) => [source.key, source]))
  const right = new Map(b.map((source) => [source.key, source]))
  const rows = [...new Set([...left.keys(), ...right.keys()])].map((key): Row => {
    const inA = left.get(key)
    const inB = right.get(key)
    const valuesA = inA?.values ?? empty
    const valuesB = inB?.values ?? empty
    return {
      key,
      name: inA?.name ?? inB?.name ?? key,
      presence: presenceOf(inA !== undefined, inB !== undefined),
      metrics: Object.fromEntries(
        metrics.map((metric) => [metric, delta(valuesA[metric] ?? null, valuesB[metric] ?? null)]),
      ),
    }
  })
  sortRows(rows, sortBy, a, b)
  return { id, sortBy, metrics, rows }
}
