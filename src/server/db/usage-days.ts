import type { Database } from "bun:sqlite"
import { type CacheConfig, type DayCheck, dayFile, readDay, writeDay } from "./day-cache.ts"
import { DbError } from "./errors.ts"
import { DAY, QUARTER, utcDayStart } from "../../shared/time.ts"
import { USAGE } from "./usage-sql.ts"

/**
 * One 15-minute slice of one session's usage with one model. `model` is "provider/id", `n` the
 * message count and `first`/`last` the times (ms) of its first and last message.
 */
export type SliceRow = {
  q: number
  sid: string
  model: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  cost: number
  n: number
  first: number
  last: number
}

/** What a usage read asks for: messages in [from, to] (ms), by the server's clock `serverNow`. */
export type Range = { from: number; to: number; serverNow: number; cache: CacheConfig }

/** The newest days stay live: messages in flight still change, so they are never cached. */
const LIVE_DAYS = 2
/** How long a request waits for missing days before it answers `warming`; under the 20 s timeout. */
const WARM_BUDGET_MS = 15_000

const dayName = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)

/** Messages with `time_created` in [from, to): one row per slice, session and model. */
function readSlices(db: Database, from: number, to: number): SliceRow[] {
  return db
    .query(
      `${USAGE} SELECT t / ${QUARTER} AS q, s AS sid, p || '/' || id AS model,
        sum(input) AS input, sum(output) AS output, sum(reasoning) AS reasoning,
        sum(cacheRead) AS cacheRead, sum(cacheWrite) AS cacheWrite, sum(cost) AS cost,
        count(*) AS n, min(t) AS first, max(t) AS last
      FROM m WHERE p IS NOT NULL AND id IS NOT NULL GROUP BY 1, 2, 3`,
    )
    .all(from, to - 1) as SliceRow[]
}

/** Every day in [from, to) that has messages, with its check value: one index-only query. */
function readChecks(db: Database, from: number, to: number): Map<number, DayCheck> {
  const rows = db
    .query(
      `SELECT time_created / ${DAY} AS day, count(*) AS n, sum(time_created % ${DAY}) AS sum
      FROM session_message WHERE time_created >= ? AND time_created < ? GROUP BY day`,
    )
    .all(from, to) as { day: number; n: number; sum: number }[]
  return new Map(rows.map((r) => [r.day, { n: r.n, sum: r.sum }]))
}

type Job = { day: number; run: () => void }
const queue: Job[] = []
let running = false

/** Reads queued days one at a time, newest first, giving the Worker's other requests a turn. */
async function drain(): Promise<void> {
  if (running) return
  running = true
  while (queue.length > 0) {
    queue.sort((a, b) => b.day - a.day)
    ;(queue.shift() as Job).run()
    await new Promise((r) => setTimeout(r, 0))
  }
  running = false
}

/** Days being read right now, so two requests for one day share the read. */
const inFlight = new Map<string, Promise<SliceRow[]>>()

/** Reads one closed day and stores it; resolves with its slices. Never writes when `file` is none. */
function fill(db: Database, day: number, check: DayCheck, file: string): Promise<SliceRow[]> {
  const key = `${file}|${check.n}|${check.sum}`
  const shared = inFlight.get(key)
  if (shared) return shared
  const job = new Promise<SliceRow[]>((resolve, reject) => {
    queue.push({
      day,
      run: () => {
        try {
          const rows = readSlices(db, day * DAY, (day + 1) * DAY)
          writeDay(file, dayName(day), check, rows)
          resolve(rows)
        } catch (e) {
          reject(e)
        }
      },
    })
  }).finally(() => inFlight.delete(key))
  job.catch(() => {}) // a fill nobody waits for any more must not crash the Worker
  inFlight.set(key, job)
  void drain()
  return job
}

/**
 * The slices of the closed days in [from, to) (a whole number of quarters). A cached day is used
 * when its check matches the database; the others are read newest first. When they are not all
 * ready within the budget, answers `warming` and the fill carries on.
 */
async function closedSlices(db: Database, r: Range, from: number, to: number) {
  const checks = readChecks(db, utcDayStart(from), to)
  const days = [...checks.keys()].sort((a, b) => b - a)
  const ready: SliceRow[][] = []
  const missing: Promise<SliceRow[]>[] = []
  for (const day of days) {
    const check = checks.get(day) as DayCheck
    const file = dayFile(r.cache, db.filename, dayName(day))
    const cached = readDay(file, dayName(day), check)
    if (cached) ready.push(cached)
    else missing.push(fill(db, day, check, file))
  }
  let settled = 0
  const all = Promise.all(missing.map((p) => p.then((rows) => (settled++, rows))))
  const budget = r.cache.warmMs ?? WARM_BUDGET_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const done = days.length - missing.length + settled
      reject(
        new DbError(
          "warming",
          `Reading usage history for the first time: ${done} of ${days.length} days`,
        ),
      )
    }, budget)
  })
  try {
    const filled = missing.length > 0 ? await Promise.race([all, late]) : []
    return [...ready, ...filled].flat().filter((s) => s.q * QUARTER >= from && s.q * QUARTER < to)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The usage slices of the messages in `range`. With the cache on, whole quarters of closed days
 * come from the day files and everything else (the live days and the cut quarters at either end)
 * is read from the database; with it off, all of it is.
 */
export async function usageSlices(db: Database, range: Range): Promise<SliceRow[]> {
  const a = Math.ceil(range.from)
  const b = Math.floor(range.to) + 1
  if (!range.cache.enabled) return readSlices(db, a, b)
  const liveFrom = utcDayStart(range.serverNow) - LIVE_DAYS * DAY
  const from = Math.ceil(a / QUARTER) * QUARTER
  const to = Math.min(Math.floor(b / QUARTER) * QUARTER, liveFrom)
  if (from >= to) return readSlices(db, a, b)
  const live = [
    [a, from],
    [to, b],
  ].flatMap(([x, y]) => (x < y ? readSlices(db, x, y) : []))
  return [...live, ...(await closedSlices(db, range, from, to))]
}
