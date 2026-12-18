import type { SessionListItem } from "../wire/sessions.ts"
import { dayList } from "./session-days.ts"
import type { DayUsage } from "./session-days.ts"

/** One root session's usage in a range, with what it spent per model and per local day. */
export type SessionTally = {
  id: string
  title: string
  tokens: number
  cost: number
  first: number
  last: number
  perModel: Map<string, { tokens: number; cost: number }>
  /** Keyed by the local day's start, ms. */
  days: Map<number, DayUsage>
}

/**
 * The `limit` largest sessions by tokens and by cost (a session in both lists appears once), and
 * how many had any usage per metric. `model` is the index, in `models`, of the one it spent most
 * on, or -1 when that model is not listed.
 */
export function topSessions(tallies: Array<SessionTally>, models: Array<string>, limit: number) {
  const items = new Map<string, SessionListItem>()
  const rank = (metric: "tokens" | "cost") => {
    const all = tallies
      .filter((t) => t[metric] > 0)
      .sort((a, b) => b[metric] - a[metric] || a.first - b.first)
    for (const t of all.slice(0, limit)) {
      if (items.has(t.id)) {
        continue
      }
      const top = [...t.perModel].sort(
        (a, b) => b[1].cost - a[1].cost || b[1].tokens - a[1].tokens,
      )[0]?.[0]
      items.set(t.id, {
        id: t.id,
        title: t.title,
        tokens: t.tokens,
        cost: t.cost,
        first: t.first,
        last: t.last,
        model: top ? models.indexOf(top) : -1,
        days: dayList(t.days),
      })
    }
    return all.length
  }
  const total = { tokens: rank("tokens"), cost: rank("cost") }
  return { sessions: [...items.values()], total }
}
