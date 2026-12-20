/**
 * The preview's synthetic cast, the same story as the Storyboard design fixtures
 * (`docs/design/usage-views/`). The first 24 sessions (3 to 16 Dec 2026) are that cast, with the same
 * seeds and draw order, so its numbers reproduce. The rest are added on top: eight small sessions
 * that push the week past the 20-session list (one day then shows a real "Other sessions" remainder),
 * and lighter sessions from 17 Nov to 2 Dec for the 30-day period. Pure data, no real names.
 */
import type { UnitInfo } from "../../src/model/dataset.ts"
import { MINUTE } from "../../src/shared/time.ts"
import { mulberry32, seededRandom } from "./prng.ts"
import { CATALOG } from "./model.ts"
import type { StoredRow, StoredSession } from "./model.ts"

/** The clock the cast is written against: 16 Dec 2026, 15:30 local. The preview pins its "now" here. */
export const CAST_NOW = new Date(2026, 11, 16, 15, 30).getTime()

/** A sub-agent part: agent, model index, millions of tokens, and days after the root's start. */
type Sub = [agent: string, model: number, mtok: number, days?: number]
/** One root session: day of Dec (0 and below are Nov), hour, title, root agent, model, Mtok, subs. */
type Seed = [
  day: number,
  hour: number,
  title: string,
  agent: string,
  model: number,
  mtok: number,
  subs: Array<Sub>,
]

/** The Storyboard cast, 3 to 16 Dec. Models: 0 Sonnet, 1 Opus, 2 GPT, 3 Gemini. */
const CAST: Array<Seed> = [
  [3, 10, "Sketch onboarding checklist", "plan", 1, 1.4, [["explore", 3, 0.5]]],
  [3, 15, "Fix flaky date parser test", "build", 0, 2.1, [["explore", 3, 0.3]]],
  [4, 9, "Port CSV export to streams", "build", 0, 3.2, [["general", 2, 0.6]]],
  [4, 14, "Outline cache eviction plan", "plan", 2, 0.9, []],
  [5, 11, "Rename billing fixtures", "build", 0, 0.7, []],
  [
    7,
    10,
    "Profile slow search query",
    "build",
    1,
    4.1,
    [
      ["explore", 3, 0.9],
      ["general", 0, 0.4],
    ],
  ],
  [7, 16, "Draft API error codes", "plan", 1, 1.1, [["explore", 0, 0.4]]],
  [8, 9, "Add retry to webhook sender", "build", 0, 2.6, [["explore", 3, 0.4]]],
  [8, 13, "Review PR feedback on sync job", "build", 2, 1.2, []],
  [9, 10, "Migrate settings page to tabs", "build", 0, 3.4, [["explore", 3, 0.7]]],
  [
    9,
    15,
    "Plan metrics dashboard",
    "plan",
    1,
    1.7,
    [
      ["explore", 3, 0.6],
      ["general", 2, 0.3],
    ],
  ],
  [10, 7, "Wire up the login form", "build", 1, 4.2, [["explore", 3, 0.6]]],
  [10, 11, "Plan release of token usage", "plan", 2, 1.9, [["explore", 3, 0.7]]],
  [10, 16, "Tidy lint warnings", "build", 0, 0.4, []],
  [11, 9, "Add timezone bucketing", "build", 0, 1.3, [["explore", 3, 0.3]]],
  [11, 13, "Sketch dark theme palette", "build", 1, 1.6, []],
  [11, 17, "Review PR feedback on usage view", "build", 0, 1.1, [["general", 2, 0.4]]],
  [12, 11, "Write fixture generator", "build", 2, 0.5, []],
  [13, 15, "Summarise weekly spend", "plan", 2, 1.2, [["general", 2, 0.4]]],
  // A multi-day session (Sun to Tue): its explore part runs a day later, its general part two days later.
  [
    13,
    10,
    "Trace memory leak in worker",
    "build",
    1,
    2.4,
    [
      ["explore", 3, 0.8, 1],
      ["general", 0, 0.5, 2],
    ],
  ],
  [15, 9, "Review PR feedback on export", "build", 1, 1.0, [["explore", 3, 0.3]]],
  [15, 14, "Plan schema for audit log", "plan", 1, 1.3, [["explore", 0, 0.6]]],
  [
    16,
    8,
    "Debug OpenCode plugin RPC and reconcile delayed session responses across service boundaries while preserving keyboard focus through rapid cross-period navigation",
    "build",
    0,
    9.8,
    [
      ["explore", 3, 1.6],
      ["explore", 0, 1.2],
      ["general", 0, 0.7],
    ],
  ],
  [16, 13, "Refactor session explorer state", "build", 0, 1.8, [["explore", 3, 0.4]]],
]

/** Small sessions in the week: the smallest one (Mon 14 Dec) falls outside the 20-session list. */
const SMALL: Array<Seed> = [
  [10, 12, "Check tooltip copy", "plan", 3, 0.12, []],
  [11, 15, "Fix a typo in the footer", "build", 3, 0.1, []],
  [11, 11, "Tidy a changelog entry", "build", 3, 0.11, []],
  [12, 9, "Sort the period menu", "build", 3, 0.13, []],
  [13, 16, "Rename a CSS class", "build", 3, 0.14, []],
  [14, 11, "Quick question about rates", "plan", 3, 0.06, []],
  [15, 10, "Check a stale link", "build", 3, 0.09, []],
  [16, 10, "Note the Wednesday standup", "build", 3, 0.12, []],
]

/** Lighter sessions from 17 Nov to 2 Dec, so the 30-day period has a month of usage. */
const EARLIER: Array<Seed> = [
  [-13, 10, "Set up the plugin skeleton", "build", 1, 2.2, [["explore", 3, 0.5]]],
  [-12, 14, "Compare storage layouts", "plan", 2, 1.1, []],
  [-11, 9, "Fix settings sync race", "build", 0, 3.0, [["general", 2, 0.4]]],
  [-10, 16, "Draft release notes", "plan", 1, 0.8, []],
  [-9, 14, "Port the cache note", "plan", 3, 0.7, []],
  [-8, 11, "Refactor totals reader", "build", 0, 2.8, [["explore", 3, 0.6]]],
  [-7, 10, "Triage crash on resize", "build", 1, 1.9, []],
  [-6, 15, "Audit cost rounding", "build", 2, 0.9, [["explore", 3, 0.3]]],
  [-5, 9, "Add model colours", "build", 1, 2.1, []],
  [-4, 13, "Plan token budget alerts", "plan", 0, 1.5, [["explore", 3, 0.4]]],
  [-3, 10, "Bench worker startup", "build", 0, 2.6, [["general", 0, 0.5]]],
  [-2, 16, "Write the sessions spec", "plan", 1, 1.0, []],
  [-1, 11, "Tidy the tool call list", "build", 3, 1.2, []],
  [0, 9, "Review the November spend", "plan", 2, 0.9, [["general", 2, 0.3]]],
  [1, 10, "Fix a flaky chart test", "build", 0, 2.4, [["explore", 3, 0.5]]],
  [2, 15, "Add the period menu dates", "build", 1, 1.6, []],
]

const SUB_TITLES = [
  "Map usage tables",
  "Check SQL indexes",
  "Write unit tests",
  "Read timeline.tsx",
  "Summarise findings",
  "Patch aggregate helper",
]
const TOOLS = ["read", "bash", "edit", "grep", "glob", "webfetch", "todowrite"]

/** The cost of a split, from the catalog's prices (USD per million tokens). */
function costOf(split: Split, model: number) {
  const [input, output, cacheRead, cacheWrite] = CATALOG[model]?.price ?? [0, 0, 0, 0]
  return (
    (split.input * (input ?? 0) +
      (split.output + split.reasoning) * (output ?? 0) +
      split.cacheRead * (cacheRead ?? 0) +
      split.cacheWrite * (cacheWrite ?? 0)) /
    1e6
  )
}

type Split = Pick<StoredRow, "input" | "output" | "reasoning" | "cacheRead" | "cacheWrite">

/** Splits a message's tokens by kind. Draws from `r` in the Storyboard's order. */
function splitOf(tokens: number, model: number, r: () => number): Split {
  const reasoning = CATALOG[model]?.reasoning ? 0.004 + r() * 0.01 : 0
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

/** Builds every session, in order. One PRNG runs through all of them, so the order matters. */
function build(seeds: Array<Seed>): Array<StoredSession> {
  const r = mulberry32(42)
  const tools = seededRandom(7)
  return seeds.map(([d, h, title, agent, model, mtok, subs], i) => {
    const id = `ses_${String(i + 1).padStart(2, "0")}`
    const start = new Date(2026, 11, d, h, Math.floor(r() * 50)).getTime()
    const units: Array<UnitInfo> = [
      { s: 0, id, title, agent, depth: 0, parent: -1, created: start },
    ]
    const rows: Array<StoredRow> = []
    const addPart = (u: number, mdl: number, tokens: number, t: number) => {
      const split = splitOf(tokens * 1e6, mdl, r)
      rows.push({ ...split, k: mdl, u, t, e: t + MINUTE, cost: costOf(split, mdl) })
    }
    addPart(0, model, mtok, start)
    subs.forEach(([subAgent, mdl, mt, days = 0], j) => {
      const u = units.length
      const at = start + days * 24 * 60 * MINUTE + (j + 1) * 10 * MINUTE
      units.push({
        s: 0,
        id: `${id}_sub${u}`,
        title: SUB_TITLES[u % SUB_TITLES.length] ?? "Summarise findings",
        agent: subAgent,
        depth: 1,
        parent: 0,
        created: at,
      })
      addPart(u, mdl, mt, at)
    })
    // The Storyboard drew each session's minutes and messages here. Drawn too, to keep the sequence.
    r()
    r()
    rows.sort((a, b) => a.t - b.t)
    const counts: Record<string, number> = {}
    for (const name of TOOLS) {
      if (tools.rng() < 0.8) {
        counts[name] = tools.int(1, 40)
      }
    }
    if (units.length > 1) {
      counts.subagent = units.length - 1
    }
    return { id, tools: counts, compactions: 0, units, rows }
  })
}

/** Every synthetic session, in order: the Storyboard cast first, then the additions. */
export const CAST_SESSIONS: Array<StoredSession> = build([...CAST, ...SMALL, ...EARLIER])
