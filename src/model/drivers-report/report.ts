import { judgeSession } from "../cache-rule.ts"
import type { Item } from "../cache-rule.ts"
import { DAY, HOUR, MINUTE } from "../../shared/time.ts"
import { createContext, START } from "./context.ts"
import { costOf, missCostOf, promptOf } from "./prices.ts"
import type { Cost, Prices } from "./prices.ts"
import { addRequest, at, band, emptySum, median, mergeSum } from "./sums.ts"
import type { Sum } from "./sums.ts"
import { classOf, wakeOf } from "./wake.ts"
import type { Entry, Request, Session } from "./types.ts"

const PROMPT_BANDS: Array<[number, string]> = [
  [50_000, "<50k"],
  [100_000, "50-100k"],
  [150_000, "100-150k"],
  [200_000, "150-200k"],
  [300_000, "200-300k"],
]
const POSITION_BANDS: Array<[number, string]> = [
  [11, "1-10"],
  [51, "11-50"],
  [201, "51-200"],
  [501, "201-500"],
]
const AGE_BANDS: Array<[number, string]> = [
  [HOUR, "<1h"],
  [6 * HOUR, "1-6h"],
  [DAY, "6-24h"],
  [3 * DAY, "1-3d"],
]
const GAP_BANDS: Array<[number, string]> = [
  [5 * MINUTE, "<5m"],
  [HOUR, "5-60m"],
]

type SourceSum = { source: string; tokens: number; usd: number; requests: number }
type ToolSum = {
  name: string
  calls: number
  failed: number
  resultChars: number
  /** Prompt tokens that re-read this tool's results and inputs, over all later requests. */
  carriedTokens: number
  carriedUsd: number
}
type SkillSum = {
  id: string
  loads: number
  chars: number
  carriedTokens: number
  carriedUsd: number
}
type Turns = Sum & { turns: number; quietTurns: number; quietUsd: number }
type Misses = { misses: number; resent: number; usd: number }

type SessionSum = Sum & { id: string; maxPrompt: number; hours: number }

/** Every running total the report builds. */
function createTotals() {
  return {
    total: emptySum(),
    models: new Map<string, Sum>(),
    prompts: new Map<string, Sum>(),
    positions: new Map<string, Sum>(),
    ages: new Map<string, Sum>(),
    classes: new Map<string, Sum>(),
    wakes: new Map<string, Turns>(),
    misses: new Map<string, Misses>(),
    sources: new Map<string, SourceSum>(),
    tools: new Map<string, ToolSum>(),
    skills: new Map<string, SkillSum>(),
    sessions: [] as Array<SessionSum>,
    starts: [] as Array<number>,
    compactions: [] as Array<number>,
    coverages: [] as Array<number>,
    turns: 0,
  }
}
type Totals = ReturnType<typeof createTotals>

const toolSum = (name: string): ToolSum => ({
  name,
  calls: 0,
  failed: 0,
  resultChars: 0,
  carriedTokens: 0,
  carriedUsd: 0,
})
const skillSum = (id: string): SkillSum => ({
  id,
  loads: 0,
  chars: 0,
  carriedTokens: 0,
  carriedUsd: 0,
})

/** Splits one request's prompt, and its prompt cost, over what the context held. */
function carry(
  totals: Totals,
  shares: Map<string, number>,
  prompt: number,
  cost: Cost | undefined,
) {
  const promptUsd = cost ? cost.input + cost.cacheRead + cost.cacheWrite : 0
  for (const [source, share] of shares) {
    const tokens = share * prompt
    const usd = share * promptUsd
    if (source.startsWith("skill: ")) {
      const skill = at(totals.skills, source.slice(7), () => skillSum(source.slice(7)))
      skill.carriedTokens += tokens
      skill.carriedUsd += usd
      continue
    }
    const sum = at(totals.sources, source, () => ({ source, tokens: 0, usd: 0, requests: 0 }))
    sum.tokens += tokens
    sum.usd += usd
    sum.requests++
    const tool = /^tool (?:result|input): (.*)$/.exec(source)?.[1]
    if (tool !== undefined) {
      const carried = at(totals.tools, tool, () => toolSum(tool))
      carried.carriedTokens += tokens
      carried.carriedUsd += usd
    }
  }
}

function countUses(totals: Totals, request: Request) {
  for (const use of request.tools) {
    const tool = at(totals.tools, use.name, () => toolSum(use.name))
    tool.calls++
    tool.failed += use.failed ? 1 : 0
    tool.resultChars += use.resultChars
    if (use.skill !== null) {
      const id = use.skill
      const skill = at(totals.skills, id, () => skillSum(id))
      skill.loads++
      skill.chars += use.resultChars
    }
  }
}

function countAttached(totals: Totals, entry: Entry) {
  for (const { id, chars } of entry.skills) {
    const skill = at(totals.skills, id, () => skillSum(id))
    skill.loads++
    skill.chars += chars
  }
}

/** The cache-miss rule's view of a session, so this report counts misses as `cache` does. */
function judgments(session: Session) {
  const items = session.items.flatMap((item, seq): Array<Item> => {
    if (item.kind === "request") {
      return [{ kind: "turn", seq, turn: item }]
    }
    return item.notice === null ? [] : [{ kind: "notice", seq, notice: item.notice }]
  })
  return new Map(judgeSession(items, session.parent !== null).map((judged) => [judged.seq, judged]))
}

type Scope = {
  from: number
  to: number
  /** Count only requests of this agent. */
  agent?: string
  prices: Prices
}

type Turn = { wake: string; quiet: boolean; sum: Sum }

function closeTurn(totals: Totals, turn: Turn) {
  if (turn.sum.requests === 0) {
    return
  }
  const wake = at(totals.wakes, turn.wake, () => ({
    ...emptySum(),
    turns: 0,
    quietTurns: 0,
    quietUsd: 0,
  }))
  mergeSum(wake, turn.sum)
  wake.turns++
  totals.turns++
  if (turn.quiet) {
    wake.quietTurns++
    wake.quietUsd += turn.sum.usd
  }
}

/** Reads one whole session, and counts the requests that are in scope. */
function addSession(totals: Totals, session: Session, scope: Scope) {
  const context = createContext()
  const judged = judgments(session)
  const own: SessionSum = { ...emptySum(), id: session.id, maxPrompt: 0, hours: 0 }
  let turn: Turn = { wake: "first message", quiet: true, sum: emptySum() }
  let position = 0
  let born: number | undefined
  let previous: Request | undefined
  let lastPrompt = 0

  for (const [seq, item] of session.items.entries()) {
    if (item.kind === "entry") {
      const wake = wakeOf(item)
      if (wake !== undefined && position > 0) {
        closeTurn(totals, turn)
        turn = { wake, quiet: true, sum: emptySum() }
      }
      const counted = item.at >= scope.from && item.at <= scope.to
      if (counted && item.type === "compaction") {
        totals.compactions.push(lastPrompt)
      }
      if (counted) {
        countAttached(totals, item)
      }
      context.entry(item)
      continue
    }
    born ??= item.start
    position++
    const prompt = promptOf(item)
    const { shares, coverage } = context.compose(prompt, item.model.split("/")[0] ?? "")
    // Quiet means no tool call in the whole turn, so every request counts here, not only those in scope.
    turn.quiet &&= item.tools.length === 0
    const inScope =
      item.start >= scope.from &&
      item.start <= scope.to &&
      (scope.agent === undefined || item.agent === scope.agent)
    if (inScope) {
      const cost = costOf(scope.prices, item)
      for (const sum of [
        totals.total,
        own,
        turn.sum,
        at(totals.models, item.model, emptySum),
        at(totals.prompts, band(prompt, PROMPT_BANDS, "300k+"), emptySum),
        at(totals.positions, band(position, POSITION_BANDS, "501+"), emptySum),
        at(totals.ages, band(item.start - born, AGE_BANDS, "3d+"), emptySum),
        at(totals.classes, classOf(item), emptySum),
      ]) {
        addRequest(sum, item, cost)
      }
      own.maxPrompt = Math.max(own.maxPrompt, prompt)
      own.hours = (item.start - born) / HOUR
      if (position === 1) {
        totals.starts.push(prompt)
      }
      totals.coverages.push(coverage)
      countUses(totals, item)
      carry(totals, shares, prompt, cost)
      const judgment = judged.get(seq)
      if (judgment?.miss && previous) {
        const gap = band(item.start - previous.start, GAP_BANDS, ">1h")
        const miss = at(totals.misses, `${judgment.reason} · gap ${gap} · ${turn.wake}`, () => ({
          misses: 0,
          resent: 0,
          usd: 0,
        }))
        miss.misses++
        miss.resent += judgment.resent
        miss.usd += missCostOf(scope.prices, item, judgment.resent)
      }
    }
    // A request with no prompt is not judged, so it cannot be the previous request of a miss.
    if (prompt > 0) {
      previous = item
    }
    lastPrompt = prompt
    context.request(item)
  }
  closeTurn(totals, turn)
  if (own.requests > 0) {
    totals.sessions.push(own)
  }
}

const byUsd = <T extends { usd: number }>(a: T, b: T) => b.usd - a.usd
const named = <T extends Sum>(map: Map<string, T>) =>
  [...map].map(([name, sum]) => ({ name, ...sum })).sort(byUsd)

/**
 * What drives the usage of the requests in scope. Token counts are measured. Cost is a list
 * price. Every split of a prompt into sources is an estimate, except the starting context.
 */
export function buildDriversReport(sessions: Array<Session>, scope: Scope) {
  const totals = createTotals()
  for (const session of sessions) {
    addSession(totals, session, scope)
  }
  return {
    total: totals.total,
    /** Median of estimated tokens over measured prompt tokens: 1 means the estimates fit. */
    estimateCoverage: median(totals.coverages),
    sessions: totals.sessions.length,
    turns: totals.turns,
    startingContext: {
      sessions: totals.starts.length,
      median: median(totals.starts),
      mean:
        totals.starts.length === 0
          ? null
          : totals.starts.reduce((a, b) => a + b, 0) / totals.starts.length,
      source: START,
    },
    compactions: {
      count: totals.compactions.length,
      medianPromptBefore: median(totals.compactions),
    },
    models: named(totals.models),
    sources: [...totals.sources.values()].sort(byUsd),
    wakes: named(totals.wakes),
    classes: named(totals.classes),
    promptSizes: named(totals.prompts),
    positions: named(totals.positions),
    ages: named(totals.ages),
    misses: [...totals.misses].map(([name, miss]) => ({ name, ...miss })).sort(byUsd),
    tools: [...totals.tools.values()].sort((a, b) => b.carriedTokens - a.carriedTokens),
    skills: [...totals.skills.values()].sort((a, b) => b.carriedTokens - a.carriedTokens),
    topSessions: totals.sessions.sort(byUsd),
  }
}
