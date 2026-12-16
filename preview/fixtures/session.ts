import type { UnitInfo } from "../../src/model/dataset.ts"
import { HOUR, MINUTE, SECOND } from "../../src/shared/time.ts"
import { CATALOG } from "./model.ts"
import type { Catalog, StoredRow, StoredSession } from "./model.ts"
import type { Random } from "./prng.ts"

const TITLES = [
  "Fix token usage totals on resize",
  "Refactor session explorer state",
  "Add heatmap legend",
  "Debug OpenCode plugin RPC",
  "Review PR feedback on usage view",
  "Investigate slow session query",
  "Tune skeleton timing",
  "Draft onboarding copy for signup",
  "Compare model pricing tiers",
  "Plan release of token usage",
  "Explain cache hit rate",
  "Audit compaction behaviour",
  "Wire up the login form",
  "Sketch dark theme palette",
  "Triage flaky db test",
  "Add timezone bucketing",
  "Fix flaky login test",
  "Summarise weekly spend",
]
const SUB_TITLES = [
  "Map usage tables",
  "Check SQL indexes",
  "Write unit tests",
  "Read timeline.tsx",
  "Summarise findings",
  "Patch aggregate helper",
]
const AGENTS = ["worker", "explore", "general", "implementer"]
const TOOLS = ["read", "bash", "edit", "grep", "glob", "webfetch", "todowrite"]
/** Which model a root session runs on: opus, sonnet, gpt, gemini. */
const ROOT_MODELS: Array<[number, number]> = [
  [0, 4],
  [1, 3],
  [2, 2],
  [3, 1],
]
const SONNET = 1
const GEMINI = 3

const costOf = (r: Omit<StoredRow, "cost" | "k" | "u" | "t" | "e">, price: Catalog["price"]) =>
  (r.input * price[0] +
    (r.output + r.reasoning) * price[1] +
    r.cacheRead * price[2] +
    r.cacheWrite * price[3]) /
  1_000_000

/**
 * Builds one root session and its subagent tree from `start`. Returns null when no message falls
 * before `now`. `seqNo` only names the session.
 */
export function makeSession(
  r: Random,
  now: number,
  seqNo: number,
  start: number,
): StoredSession | null {
  const { rng, int, weighted, pick } = r
  const id = `ses_fx${String(seqNo).padStart(3, "0")}`
  const rootK = weighted(ROOT_MODELS)
  const heavy = rng() < 0.15
  const bursts = weighted<number>([
    [1, 6],
    [2, 3],
    [3, 1],
  ])
  const units: Array<UnitInfo> = [
    { s: 0, id, title: pick(TITLES), agent: "", depth: 0, parent: -1, created: start },
  ]
  const rows: Array<StoredRow> = []
  let compactions = 0

  /** Messages from `from`, one after another; returns when the last one ended. */
  const emit = (u: number, k: number, from: number, count: number, compaction = false): number => {
    let t = from
    let ctx = int(9_000, 22_000)
    for (let i = 0; i < count && t <= now; i++) {
      const e = t + int(4, 45) * SECOND
      ctx = Math.min(170_000, ctx + int(600, 5_000))
      const row: Omit<StoredRow, "cost"> = {
        k,
        u,
        t,
        e,
        input: compaction ? int(20, 200) : int(300, 4_000),
        output: compaction ? int(200, 600) : int(120, 1_800),
        reasoning: CATALOG[k]?.reasoning ? int(0, 1_200) : 0,
        cacheRead: ctx,
        cacheWrite: i === 0 || rng() < 0.15 ? int(2_000, 18_000) : 0,
      }
      rows.push({ ...row, cost: costOf(row, (CATALOG[k] as Catalog).price) })
      if (compaction) {
        compactions++
      }
      t = e + int(8, 90) * SECOND
    }
    return t
  }

  const spawn = (parent: number, depth: number, created: number) => {
    const u = units.length
    const agent = pick(AGENTS)
    units.push({
      s: 0,
      id: `${id}_sub${u}`,
      title: pick(SUB_TITLES),
      agent,
      depth,
      parent,
      created,
    })
    const k = agent === "explore" ? GEMINI : rng() < 0.3 ? SONNET : rootK
    emit(u, k, created + int(0, 20) * SECOND, int(3, 12))
    if (depth < 2 && rng() < 0.3) {
      spawn(u, depth + 1, created + int(1, 10) * MINUTE)
    }
  }

  let t = start
  for (let b = 0; b < bursts && t <= now; b++) {
    const burstStart = t
    t = emit(0, rootK, t, heavy ? int(30, 60) : int(6, 24))
    if (rng() < 0.25) {
      t = emit(0, rootK, t, 1, true)
    }
    if (b === 0 && rng() < 0.7) {
      for (let j = int(1, 4); j > 0; j--) {
        spawn(0, 1, burstStart + int(1, 10) * MINUTE)
      }
    }
    // Pause before the next burst: long enough that the timeline draws an idle marker.
    if (b < bursts - 1) {
      t += int(2, 6) * HOUR
    }
  }
  if (!rows.length) {
    return null
  }

  rows.sort((a, b) => a.t - b.t)
  const tools: Record<string, number> = {}
  for (const name of TOOLS) {
    if (rng() < 0.8) {
      tools[name] = int(1, 40)
    }
  }
  if (units.length > 1) {
    tools.subagent = units.length - 1
  }
  return { id, tools, compactions, units, rows }
}
