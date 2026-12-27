/**
 * Compares two periods, row by row. Each row has a value of each metric in period A and in period
 * B. The change is A minus B, and the percent is that change over B. Pure data: the commands build
 * the sources from their own reports, and the text and JSON views read the sections.
 */

export type Values = Record<string, number | null>

/** One row of a command's report, with its metric values in one period. */
export type Source = { key: string; name: string; values: Values }

type Presence = "both" | "a-only" | "b-only"

/** One metric of one row. `percent` is null when B is zero or either value is missing. */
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

/** A table of rows, sorted by its first metric, largest first. */
export type Section = { id: string; metrics: Array<string>; rows: Array<Row> }

export type Span = { from: string; to: string; timeZone: string; days: number }

/** The periods being compared. `equalLength` says whether the two spans have the same days. */
export type CompareHead = {
  vs: "previous" | "range"
  a: Span
  b: Span
  equalLength: boolean
}

const COMPARE_SCHEMA_VERSION = 1

/** The `compare` block of a JSON report. The top-level fields of that report stay period A. */
export function compareBlock(head: CompareHead, sections: Array<Section>) {
  return { schemaVersion: COMPARE_SCHEMA_VERSION, ...head, sections }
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

/** The larger of a row's two values of one metric, for sorting. */
function weight(row: Row, metric: string): number {
  const found = row.metrics[metric]
  return Math.max(Math.abs(found?.a ?? 0), Math.abs(found?.b ?? 0))
}

/**
 * One section. A row that exists in only one period takes `empty` for the other side: counts are
 * 0, and a median is null. Rows keep their keys, so a row is matched across periods by key only.
 */
export function diffSection(input: {
  id: string
  metrics: Array<string>
  a: Array<Source>
  b: Array<Source>
  empty: Values
}): Section {
  const { id, metrics, a, b, empty } = input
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
  const first = metrics[0] ?? ""
  rows.sort(
    (p, q) => weight(q, first) - weight(p, first) || (p.key < q.key ? -1 : Number(p.key > q.key)),
  )
  return { id, metrics, rows }
}
