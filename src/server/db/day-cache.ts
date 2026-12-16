import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { resolvedPath } from "./open.ts"
import type { SliceRow } from "./usage-days.ts"

/** Where the closed-day files live and whether to use them. */
export type CacheConfig = {
  root: string
  enabled: boolean
  /** How long a request waits for missing days before it answers `warming` (a test hook). */
  warmMs?: number
}

/** What a day holds in the database: its message count and the sum of their times in the day. */
export type DayCheck = { n: number; sum: number }

type DayFile = {
  v: 1
  day: string
  check: DayCheck
  models: string[]
  sessions: string[]
  /** [q, session, model, input, output, reasoning, cacheRead, cacheWrite, cost, n, first, last]. */
  rows: number[][]
}

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x)

/** `<root>/v1/<hash of the database path>/<YYYY-MM-DD>.json`. Change `v1` if the rows change. */
export function dayFile(cfg: CacheConfig, dbPath: string, day: string): string {
  const hash = createHash("sha1").update(resolvedPath(dbPath)).digest("hex").slice(0, 10)
  return join(cfg.root, "v1", hash, `${day}.json`)
}

/** The slices of a cached day when the file is whole and its check matches; else undefined. */
export function readDay(file: string, day: string, check: DayCheck): SliceRow[] | undefined {
  try {
    const f = JSON.parse(readFileSync(file, "utf8")) as DayFile
    if (f.v !== 1 || f.day !== day) return undefined
    if (f.check.n !== check.n || f.check.sum !== check.sum) return undefined
    return f.rows.map((r) => {
      const [q, s, m, input, output, reasoning, cacheRead, cacheWrite, cost, n, first, last] = r
      const sid = f.sessions[s as number]
      const model = f.models[m as number]
      if (sid === undefined || model === undefined || !r.every(isNum) || r.length !== 12)
        throw new Error("malformed row")
      return {
        q,
        sid,
        model,
        input,
        output,
        reasoning,
        cacheRead,
        cacheWrite,
        cost,
        n,
        first,
        last,
      } as SliceRow
    })
  } catch {
    return undefined // missing, unreadable or malformed: the day counts as missing
  }
}

/** Writes a day to a temporary file and renames it into place. A failure is not an error. */
export function writeDay(file: string, day: string, check: DayCheck, rows: SliceRow[]): void {
  const models = [...new Set(rows.map((r) => r.model))]
  const sessions = [...new Set(rows.map((r) => r.sid))]
  const modelAt = new Map(models.map((m, i) => [m, i]))
  const sessionAt = new Map(sessions.map((s, i) => [s, i]))
  const body: DayFile = {
    v: 1,
    day,
    check,
    models,
    sessions,
    rows: rows.map((r) => [
      r.q,
      sessionAt.get(r.sid) as number,
      modelAt.get(r.model) as number,
      r.input,
      r.output,
      r.reasoning,
      r.cacheRead,
      r.cacheWrite,
      r.cost,
      r.n,
      r.first,
      r.last,
    ]),
  }
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  try {
    mkdirSync(join(file, ".."), { recursive: true })
    writeFileSync(tmp, JSON.stringify(body))
    renameSync(tmp, file)
  } catch {
    // The cache only saves time: a full disk or a read-only folder must not fail a request.
  }
}
