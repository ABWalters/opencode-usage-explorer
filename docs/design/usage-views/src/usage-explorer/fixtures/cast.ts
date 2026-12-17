/**
 * One synthetic cast for every direction: sessions from 3 to 16 Dec 2026, each a root agent plus
 * subagent parts, every part on one model with a full token split and a priced cost. Every view
 * (by agent, by model, by session, per day) is a sum over the same parts, so figures agree.
 * No real names or data.
 */

export const NOW = new Date(2026, 11, 16, 15, 30).getTime()
const DAY = 86_400_000
export const day = (d: number) => new Date(2026, 11, d).getTime()

export type AgentId = "build" | "plan" | "explore" | "general"
export const AGENTS: AgentId[] = ["build", "plan", "explore", "general"]
/** Primary agents start sessions; subagents run inside them. */
export const PRIMARY: AgentId[] = ["build", "plan"]

export type Model = { id: string; provider: string }
export const MODELS: Model[] = [
  { id: "claude-sonnet-5-5", provider: "anthropic" },
  { id: "claude-opus-5-5", provider: "anthropic" },
  { id: "gpt-6.1-sol", provider: "openai" },
  { id: "gemini-4-flash", provider: "google" },
]

/** USD per million tokens: input, output (reasoning bills as output), cache read, cache write. */
const PRICE = [
  [3, 15, 0.3, 3.75],
  [5, 25, 0.5, 6.25],
  [1.25, 10, 0.125, 0],
  [0.3, 2.5, 0.03, 0],
]

export type Split = {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}
export const KINDS: { key: keyof Split; label: string }[] = [
  { key: "cacheRead", label: "Cache read" },
  { key: "cacheWrite", label: "Cache write" },
  { key: "input", label: "Input" },
  { key: "output", label: "Output" },
  { key: "reasoning", label: "Reasoning" },
]

export type Part = {
  session: string
  agent: AgentId
  model: number
  /** When the part's messages ran (ms). */
  t: number
  split: Split
  tokens: number
  cost: number
}

export type Session = {
  id: string
  title: string
  /** The root session's agent, as stored on the session. */
  agent: AgentId
  start: number
  minutes: number
  messages: number
  parts: Part[]
}

/** A small seeded generator, so every render draws the same cast. */
function prng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function splitOf(tokens: number, model: number, r: () => number): Split {
  const reasoning = model === 3 ? 0 : 0.004 + r() * 0.01
  const output = 0.012 + r() * 0.014
  const input = 0.02 + r() * 0.025
  const cacheWrite = model >= 2 ? 0 : 0.03 + r() * 0.03
  const cacheRead = 1 - reasoning - output - input - cacheWrite
  const f = (x: number) => Math.round(tokens * x)
  return {
    input: f(input),
    output: f(output),
    reasoning: f(reasoning),
    cacheRead: f(cacheRead),
    cacheWrite: f(cacheWrite),
  }
}

function costOf(s: Split, model: number) {
  const p = PRICE[model] as number[]
  return (
    (s.input * (p[0] ?? 0) +
      (s.output + s.reasoning) * (p[1] ?? 0) +
      s.cacheRead * (p[2] ?? 0) +
      s.cacheWrite * (p[3] ?? 0)) /
    1e6
  )
}

const sum = (s: Split) => s.input + s.output + s.reasoning + s.cacheRead + s.cacheWrite

/** [day of Dec, hour, title, root agent, root model, root tokens (M), subagents]. */
type Seed = [number, number, string, AgentId, number, number, [AgentId, number, number][]]
const SEEDS: Seed[] = [
  [3, 10, "Sketch onboarding checklist", "plan", 1, 1.4, [["explore", 3, 0.5]]],
  [3, 15, "Fix flaky date parser test", "build", 0, 2.1, [["explore", 3, 0.3]]],
  [4, 9, "Port CSV export to streams", "build", 0, 3.2, [["general", 2, 0.6]]],
  [4, 14, "Outline cache eviction plan", "plan", 2, 0.9, []],
  [5, 11, "Rename billing fixtures", "build", 0, 0.7, []],
  [7, 10, "Profile slow search query", "build", 1, 4.1, [["explore", 3, 0.9], ["general", 0, 0.4]]],
  [7, 16, "Draft API error codes", "plan", 1, 1.1, [["explore", 0, 0.4]]],
  [8, 9, "Add retry to webhook sender", "build", 0, 2.6, [["explore", 3, 0.4]]],
  [8, 13, "Review PR feedback on sync job", "build", 2, 1.2, []],
  [9, 10, "Migrate settings page to tabs", "build", 0, 3.4, [["explore", 3, 0.7]]],
  [9, 15, "Plan metrics dashboard", "plan", 1, 1.7, [["explore", 3, 0.6], ["general", 2, 0.3]]],
  [10, 7, "Wire up the login form", "build", 1, 4.2, [["explore", 3, 0.6]]],
  [10, 11, "Plan release of token usage", "plan", 2, 1.9, [["explore", 3, 0.7]]],
  [10, 16, "Tidy lint warnings", "build", 0, 0.4, []],
  [11, 9, "Add timezone bucketing", "build", 0, 1.3, [["explore", 3, 0.3]]],
  [11, 13, "Sketch dark theme palette", "build", 1, 1.6, []],
  [11, 17, "Review PR feedback on usage view", "build", 0, 1.1, [["general", 2, 0.4]]],
  [12, 11, "Write fixture generator", "build", 2, 0.5, []],
  [13, 15, "Summarise weekly spend", "plan", 2, 1.2, [["general", 2, 0.4]]],
  [14, 10, "Trace memory leak in worker", "build", 1, 2.4, [["explore", 3, 0.8], ["general", 0, 0.5]]],
  [15, 9, "Review PR feedback on export", "build", 1, 1.0, [["explore", 3, 0.3]]],
  [15, 14, "Plan schema for audit log", "plan", 1, 1.3, [["explore", 0, 0.6]]],
  [16, 8, "Debug OpenCode plugin RPC", "build", 0, 9.8, [
    ["explore", 3, 1.6], ["explore", 0, 1.2], ["general", 0, 0.7],
  ]],
  [16, 13, "Refactor session explorer state", "build", 0, 1.8, [["explore", 3, 0.4]]],
]

function build(): Session[] {
  const r = prng(42)
  return SEEDS.map(([d, h, title, agent, model, m, subs], i) => {
    const id = `ses_${(i + 1).toString().padStart(2, "0")}`
    const start = new Date(2026, 11, d, h, Math.floor(r() * 50)).getTime()
    const part = (a: AgentId, mdl: number, mtok: number, offset: number): Part => {
      const split = splitOf(mtok * 1e6, mdl, r)
      return {
        session: id,
        agent: a,
        model: mdl,
        t: start + offset,
        split,
        tokens: sum(split),
        cost: costOf(split, mdl),
      }
    }
    const parts = [
      part(agent, model, m, 0),
      ...subs.map(([a, mdl, mt], j) => part(a, mdl, mt, (j + 1) * 600_000)),
    ]
    return {
      id,
      title,
      agent,
      start,
      minutes: Math.round(15 + m * 18 + r() * 20),
      messages: Math.round(10 + m * 11 + r() * 8),
      parts,
    }
  })
}

export const SESSIONS = build()
export const PARTS = SESSIONS.flatMap((s) => s.parts)

/** A period the views can show: its name, dates and range. */
export type Range = { name: string; dates: string; from: number; to: number; days: number[] }
const range = (name: string, dates: string, first: number, last: number): Range => ({
  name,
  dates,
  from: day(first),
  to: day(last) + DAY - 1,
  days: Array.from({ length: last - first + 1 }, (_, i) => day(first + i)),
})
export const LAST_7 = range("Last 7 days", "10 – 16 Dec", 10, 16)
export const PREV_7 = range("7 days", "3 – 9 Dec", 3, 9)
export const THIS_WEEK = range("This week", "14 – 16 Dec", 14, 16)
export const PREV_WEEK = range("Week", "7 – 13 Dec", 7, 13)

export const partsIn = (r: Range, keep: (p: Part) => boolean = () => true) =>
  PARTS.filter((p) => p.t >= r.from && p.t <= r.to && keep(p))
