/**
 * Timing for the indexer and the request path. The host gives server plugins no logger, so lines go
 * to the console, prefixed. `OPENCODE_USAGE_LOG` picks the level: "debug" (per slice, per chunk and
 * per request), "info" (one line per indexer run; the default) or "off".
 */

/** A slice (or request call) longer than this looks cold: its reads went to disk. */
export const COLD_MS = 300

const level = () => process.env.OPENCODE_USAGE_LOG ?? "info"

export const log = {
  debug: (line: string) => {
    if (level() === "debug") console.debug(`[token-usage] ${line}`)
  },
  info: (line: string) => {
    if (level() === "debug" || level() === "info") console.info(`[token-usage] ${line}`)
  },
}

/** Nearest-rank percentile: the sample at rank ceil(p * n) in sorted order; 0 for no samples. */
export function percentile(samples: number[], p: number): number {
  if (samples.length === 0) return 0
  const sorted = [...samples].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]
}

/** One indexer slice: its wall time and the messages its chunks read. */
export type SliceSample = { ms: number; messages: number }

/** One chunk the indexer committed: its edge, range [a, b), messages read and time. */
export type ChunkTrace = { edge: "hi" | "lo"; a: number; b: number; messages: number; ms: number }

export type RunSummary = {
  slices: number
  messages: number
  totalMs: number
  maxMs: number
  p95Ms: number
  cold: number
}

export function summarize(samples: SliceSample[]): RunSummary {
  const ms = samples.map((s) => s.ms)
  return {
    slices: samples.length,
    messages: samples.reduce((t, s) => t + s.messages, 0),
    totalMs: ms.reduce((t, m) => t + m, 0),
    maxMs: Math.max(0, ...ms),
    p95Ms: percentile(ms, 0.95),
    cold: ms.filter((m) => m > COLD_MS).length,
  }
}

export function runLine(s: RunSummary, stoppedOnError = false): string {
  const fail = stoppedOnError ? " (stopped on error)" : ""
  return (
    `indexer run: ${s.totalMs.toFixed(0)} ms, slices=${s.slices}, messages=${s.messages}, ` +
    `max=${s.maxMs.toFixed(0)} ms, p95=${s.p95Ms.toFixed(0)} ms, cold(>${COLD_MS} ms)=${s.cold}${fail}`
  )
}

export function chunkLine(c: ChunkTrace): string {
  return `chunk ${c.edge} [${c.a}, ${c.b}) messages=${c.messages} ms=${c.ms.toFixed(1)}`
}

export function sliceLine(ms: number, messages: number, budgetMs: number, chunks: number): string {
  const over = ms > budgetMs ? " over-budget" : ""
  return `slice ms=${ms.toFixed(1)} messages=${messages} chunks=${chunks} budget=${budgetMs}${over}`
}

/** Request-path time by phase: the rollup's forward fill (`sync`), its stored quarters (`rolled`),
 * and the live reads of the source (`live`). The rest of the call is assembly. */
export type Phases = { sync: number; rolled: number; live: number }

export const newPhases = (): Phases => ({ sync: 0, rolled: 0, live: 0 })

/** Runs `work`, adding its time to `phase` of `into` when given. */
export function timed<T>(into: Phases | undefined, phase: keyof Phases, work: () => T): T {
  if (!into) return work()
  const t0 = performance.now()
  try {
    return work()
  } finally {
    into[phase] += performance.now() - t0
  }
}

export function requestLine(name: string, totalMs: number, p: Phases): string {
  const assembly = totalMs - p.sync - p.rolled - p.live
  return (
    `${name}: ${totalMs.toFixed(1)} ms = live ${p.live.toFixed(1)} + ` +
    `rolled ${p.rolled.toFixed(1)} + sync ${p.sync.toFixed(1)} + assembly ${assembly.toFixed(1)}`
  )
}
