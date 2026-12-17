import { fixture } from "./server-fixture.ts"

/**
 * A deterministic fixture for the parity test: a few session trees, three models and dense message
 * bursts around quarter-hour marks on days where clocks change (Berlin and New York, spring and
 * autumn), so every zone's hourly and daily buckets have something to split.
 */
const models = [
  { id: "opus", providerID: "anthropic", variant: "high" },
  { id: "opus", providerID: "anthropic", variant: "low" },
  { id: "small", providerID: "openai" },
  { id: "gem", providerID: "google" },
]
const sessions = ["r1", "c1", "r2", "r3"]
const utc = (month: number, day: number, hour = 0, minute = 0) =>
  Date.UTC(2026, month - 1, day, hour, minute)

/** Days that carry the dense bursts: around each clock change, and the 27th to 30th of March. */
const BURST_DAYS: Array<[month: number, day: number]> = [
  ...[27, 28, 29, 30].map((d): [number, number] => [3, d]),
  ...[7, 8, 9].map((d): [number, number] => [3, d]),
  ...[24, 25, 26].map((d): [number, number] => [10, d]),
  ...[30, 31].map((d): [number, number] => [10, d]),
  ...[1, 2].map((d): [number, number] => [11, d]),
]

export function parityFixture(path: string) {
  const f = fixture(
    [
      ["r1", "", "Refactor", "build", String(utc(3, 1))],
      ["c1", "r1", "Child", "worker", String(utc(3, 2))],
      ["r2", "", "Docs", "build", String(utc(3, 1))],
      ["r3", "", "Autumn", "build", String(utc(10, 20))],
    ],
    path,
  )
  let n = 0
  const add = (at: number, type = "assistant") => {
    n++
    const m = models[n % models.length]
    const base = {
      agent: ["build", "explore", "plan"][n % 3],
      model: m,
      cost: (n % 7) / 10,
      time: { completed: at + 4000 + (n % 5) * 1000 },
    }
    const tool = {
      type: "tool",
      name: ["read", "shell", "grep"][n % 3],
      state: { status: "completed" },
    }
    const data =
      type === "user"
        ? { text: "hi" }
        : {
            ...base,
            tokens: {
              input: n,
              output: n % 11,
              reasoning: n % 3,
              cache: { read: n * 3, write: n % 4 },
            },
            content: n % 2 ? [tool, { type: "text" }] : [],
          }
    const session = at < utc(10, 1) ? sessions[n % 3] : sessions[3]
    f.msg(session, type, at, data)
  }
  // A thin spread over March and October for the daily rows.
  for (let day = 1; day <= 31; day++) {
    add(utc(3, day, 10, (day * 7) % 60))
  }
  for (let day = 20; day <= 31; day++) {
    add(utc(10, day, 11, (day * 13) % 60))
  }
  // Bursts: hours around midnights and the clock changes, minutes on and around quarter marks.
  for (const [month, day] of BURST_DAYS) {
    for (const hour of [0, 1, 2, 3, 5, 12, 18, 22, 23]) {
      for (const minute of [0, 14, 15, 29, 30, 44, 45, 59]) {
        add(utc(month, day, hour, minute))
      }
    }
  }
  add(utc(3, 29, 13, 10), "user")
  add(utc(3, 29, 13, 11), "compaction")
  f.db.close()
}

export const MODEL_KEYS = ["anthropic/opus", "openai/small", "google/gem", "other/none"]
export { utc }
