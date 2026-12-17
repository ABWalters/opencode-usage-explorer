/**
 * Sums over the cast, as one `totals` answer keyed by (model, agent, bucket) would give them, plus
 * the ranked sessions list. Each view in the board is a fold of these.
 */
import {
  AGENTS,
  type AgentId,
  MODELS,
  type Part,
  type Range,
  SESSIONS,
  type Session,
  type Split,
} from "./cast.ts"

export type Metric = "tokens" | "cost"
export type Usage = { tokens: number; cost: number; split: Split }

const zero = (): Usage => ({
  tokens: 0,
  cost: 0,
  split: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
})

export function total(parts: Part[]): Usage {
  const u = zero()
  for (const p of parts) {
    u.tokens += p.tokens
    u.cost += p.cost
    for (const k of Object.keys(u.split) as (keyof Split)[]) u.split[k] += p.split[k]
  }
  return u
}

export const value = (u: { tokens: number; cost: number }, m: Metric) =>
  m === "cost" ? u.cost : u.tokens

export type Row = Usage & { key: string; index: number; parts: Part[]; sessions: number }

/** Rows by a key, largest first in the metric. */
export function groupBy(parts: Part[], keys: string[], keyOf: (p: Part) => string, m: Metric) {
  return keys
    .map((key, index) => {
      const mine = parts.filter((p) => keyOf(p) === key)
      return {
        ...total(mine),
        key,
        index,
        parts: mine,
        sessions: new Set(mine.map((p) => p.session)).size,
      }
    })
    .filter((r) => r.tokens > 0)
    .sort((a, b) => value(b, m) - value(a, m))
}

export const byAgent = (parts: Part[], m: Metric) => groupBy(parts, AGENTS, (p) => p.agent, m)
export const byModel = (parts: Part[], m: Metric) =>
  groupBy(
    parts,
    MODELS.map((x) => x.id),
    (p) => MODELS[p.model]?.id ?? "",
    m,
  )

/** One bar per day of the range, each split by a key. */
export function perDay(parts: Part[], r: Range, keyOf: (p: Part) => string) {
  return r.days.map((d) => {
    const mine = parts.filter((p) => p.t >= d && p.t < d + 86_400_000)
    const stack = new Map<string, Usage>()
    for (const p of mine) {
      const k = keyOf(p)
      const u = stack.get(k) ?? zero()
      u.tokens += p.tokens
      u.cost += p.cost
      stack.set(k, u)
    }
    return { day: d, total: total(mine), stack }
  })
}

export type SessionRow = Usage & {
  session: Session
  /** Agents in the tree, largest first, with their usage in range. */
  agents: { agent: AgentId; tokens: number; cost: number }[]
  /** The model it spent most on. */
  model: number
}

/** Root sessions with usage in the parts given (subagents rolled up), largest first. */
export function sessionsOf(parts: Part[], m: Metric): SessionRow[] {
  return SESSIONS.map((s) => {
    const mine = parts.filter((p) => p.session === s.id)
    const agents = AGENTS.map((a) => {
      const u = total(mine.filter((p) => p.agent === a))
      return { agent: a, tokens: u.tokens, cost: u.cost }
    })
      .filter((a) => a.tokens > 0)
      .sort((a, b) => value(b, m) - value(a, m))
    const models = MODELS.map((_, i) => value(total(mine.filter((p) => p.model === i)), m))
    return {
      ...total(mine),
      session: s,
      agents,
      model: models.indexOf(Math.max(...models)),
    }
  })
    .filter((r) => r.tokens > 0)
    .sort((a, b) => value(b, m) - value(a, m))
}
