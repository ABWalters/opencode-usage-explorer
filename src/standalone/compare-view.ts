import { diffSection } from "../model/compare.ts"
import type { Section, Source, Values } from "../model/compare.ts"
import { comparisonHead } from "./compare-period.ts"
import type { Comparison } from "./compare-period.ts"
import type { Label, Part } from "./compare-text.ts"

/**
 * One table of a comparison. A command writes one spec per table; the runner does the rest. A
 * command with a single table of measures uses `layout: "measures"`, which prints one line per
 * label in the text view.
 */
export type Spec<Side> = {
  id: string
  title: string
  nameHead: string
  layout: "rows" | "measures"
  /** The metric the single-period report orders its rows by, or `report` for its own order. */
  sortBy: string
  /** Every metric in the JSON section. */
  metrics: Array<string>
  /** The metrics the text view shows; each is also in `metrics`. */
  labels: Array<Label>
  /** The values for a side that lacks a row. */
  empty: Values
  sources: (side: Side) => Array<Source>
}

/** Compares two sides of one command's report over the periods of `comparison`. */
export function compareView<Side>(
  comparison: Comparison,
  specs: Array<Spec<Side>>,
  a: Side,
  b: Side,
) {
  const built = specs.map((spec) => {
    const section: Section = diffSection({
      id: spec.id,
      sortBy: spec.sortBy,
      metrics: spec.metrics,
      a: spec.sources(a),
      b: spec.sources(b),
      empty: spec.empty,
    })
    const part: Part = {
      section,
      title: spec.title,
      nameHead: spec.nameHead,
      labels: spec.labels,
      layout: spec.layout,
    }
    return { section, part }
  })
  return {
    head: comparisonHead(comparison),
    sections: built.map((entry) => entry.section),
    parts: built.map((entry) => entry.part),
  }
}

/** A metric map with every named metric at zero, for a side that lacks a row. */
export const zeros = (metrics: Array<string>): Values =>
  Object.fromEntries(metrics.map((metric) => [metric, 0]))
