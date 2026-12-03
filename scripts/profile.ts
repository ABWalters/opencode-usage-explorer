// Times every RPC against a database: `bun scripts/profile.ts <db> [tz]`. Reports server time,
// JSON payload bytes and a size hint per call. The OpenCode database is opened read-only; the
// usage rollup cache is written to its cache file (see `defaultRollupPath`). Point it at a copy
// of a big database.
import { Database } from "bun:sqlite"
import { createUsage } from "../src/server/usage.ts"

const path = process.argv[2]
if (!path) throw new Error("usage: bun scripts/profile.ts <opencode.db> [tz]")
const tz = process.argv[3] ?? "UTC"
const db = new Database(path, { readonly: true })
const q = <T>(sql: string) => db.query(sql).all() as T[]

const usage = createUsage({ path, listModels: async () => [] })
const rows: string[] = []
async function run(name: string, call: () => Promise<unknown>, reps = 3) {
  const times: number[] = []
  let out: unknown
  for (let i = 0; i < reps; i++) {
    const t0 = performance.now()
    out = await call()
    times.push(performance.now() - t0)
  }
  const bytes = JSON.stringify(out).length
  const hint = Array.isArray((out as { rows?: unknown[] })?.rows)
    ? `rows=${(out as { rows: unknown[] }).rows.length}`
    : Array.isArray((out as { calls?: unknown[] })?.calls)
      ? `calls=${(out as { calls: unknown[] }).calls.length}`
      : Array.isArray((out as { sessions?: unknown[] })?.sessions)
        ? `sessions=${(out as { sessions: unknown[] }).sessions.length}`
        : ""
  rows.push(
    `${name.padEnd(34)} first=${times[0]?.toFixed(0)}ms best=${Math.min(...times).toFixed(0)}ms bytes=${bytes} ${hint}`,
  )
}

console.log(
  "tables:",
  q<{ type: string; cnt: number }>(
    "SELECT type, count(*) AS cnt FROM session_message GROUP BY type",
  ),
)
console.log("sessions:", q("SELECT count(*) AS n FROM session_v2"))
console.log(
  "indexes:",
  q<{ name: string; sql: string }>(
    "SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name IN ('session_message','session_v2')",
  ).map((i) => i.sql ?? i.name),
)
console.log("data bytes:", q("SELECT sum(length(data)) AS b FROM session_message"))

const now = Date.now()
const DAY = 86_400_000
const big = q<{ session_id: string; n: number; b: number }>(
  `SELECT session_id, count(*) AS n, sum(length(data)) AS b FROM session_message
   GROUP BY 1 ORDER BY n DESC LIMIT 1`,
)[0]
const mid = q<{ session_id: string; n: number }>(
  `SELECT session_id, count(*) AS n FROM session_message GROUP BY 1 ORDER BY n DESC LIMIT 1 OFFSET 200`,
)[0]
console.log("biggest session:", big, "mid:", mid)

await run("info", () => usage.info())
await run("totals", () => usage.totals({ tz, now }))
for (const [label, days] of [
  ["day", 1],
  ["week", 7],
  ["month", 30],
  ["400d", 400],
] as const)
  await run(`sessions ${label} limit=20`, () =>
    usage.sessions({ from: now - days * DAY, to: now, models: [], limit: 20 }),
  )
const root = (id: string) => {
  let cur = id
  for (;;) {
    const p = (
      db.query("SELECT parent_id FROM session_v2 WHERE id=?").get(cur) as {
        parent_id: string | null
      } | null
    )?.parent_id
    if (!p) return cur
    cur = p
  }
}
for (const [label, s] of [
  ["biggest", big],
  ["mid", mid],
] as const) {
  if (!s) continue
  const id = root(s.session_id)
  await run(`session ${label}`, () => usage.session({ id, models: [] }), 2)
  const summary = await usage.session({ id, models: [] })
  const busiest = summary.days.filter((d) => d.active).sort((a, b) => b.messages - a.messages)[0]
  if (busiest)
    await run(
      `sessionDay ${label}`,
      () =>
        usage.sessionDay({
          id,
          models: summary.models.map((m) => m.key),
          from: busiest.start,
          to: busiest.end,
        }),
      2,
    )
  await run(`toolCalls ${label}`, () => usage.toolCalls({ id }), 2)
  await run(
    `toolCallList ${label}`,
    () => usage.toolCallList({ id, sort: "slowest", offset: 0, limit: 50 }),
    2,
  )
}
console.log(rows.join("\n"))
