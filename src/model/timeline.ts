import type { AgentRow, SessionDetail } from "../wire/session.ts"
import type { Metric } from "./unit.ts"
import { warpTime } from "./idle.ts"
import type { IdleGap } from "./idle.ts"
import { valueOf } from "./unit.ts"

/** One lane of the timeline: the root session (lane 0) or a subagent. */
export type Lane = AgentRow & {
  /** The usage in the active metric, and its share of the rolled-up total. */
  value: number
  share: number
  /** Index of the lane that dispatched it (-1 for the root). */
  parentLane: number
  /** Where on the parent's lane it was dispatched, clamped into the timeline, ms. */
  dispatched: number
  /** Direct subagents of this lane. */
  kids: number
  /** Whether it sent any message in range (otherwise it only has a dispatch point). */
  ran: boolean
}

export type Timeline = {
  start: number
  end: number
  /** Root first, then each subagent depth-first with siblings in start order, so a nested subagent follows its parent. */
  lanes: Array<Lane>
  /** The root's message density across the axis. */
  activity: Array<number>
  /** Pauses where nothing ran; the axis squeezes each to a short marker. */
  idle: Array<IdleGap>
  /** A time in [start, end] as 0..1 along that axis. */
  at: (ms: number) => number
  own: number
  subagents: number
  total: number
}

/**
 * When a lane's own activity started and ended, ms; undefined when it sent nothing in range (the
 * lane then only has its dispatch point).
 */
export function runSpan(lane: Lane): { first: number; last: number } | undefined {
  return lane.first !== null && lane.last !== null
    ? { first: lane.first, last: lane.last }
    : undefined
}

/** When a subagent started: its first message, else when its session was created. */
const startOf = (a: AgentRow) => a.first ?? a.created

/** The session as lanes over time: when each subagent ran, where it was dispatched from, and what it used. */
export function timeline(d: SessionDetail, metric: Metric): Timeline {
  const value = (a: AgentRow) => valueOf(a, metric)
  const total = valueOf(d, metric)
  const kidsOf = new Map<number, Array<AgentRow>>()
  for (const a of d.agents) {
    if (a.depth > 0) {
      kidsOf.set(a.parent, [...(kidsOf.get(a.parent) ?? []), a])
    }
  }
  const lanes: Array<Lane> = []
  const add = (a: AgentRow, parentLane: number) => {
    const kids = (kidsOf.get(a.unit) ?? []).sort(
      (x, y) => startOf(x) - startOf(y) || x.unit - y.unit,
    )
    const at = lanes.length
    lanes.push({
      ...a,
      value: value(a),
      share: total > 0 ? value(a) / total : 0,
      parentLane,
      dispatched: Math.min(d.last, Math.max(d.first, a.created || startOf(a))),
      kids: kids.length,
      ran: a.first !== null,
    })
    for (const k of kids) {
      add(k, at)
    }
  }
  const root = d.agents.find((a) => a.depth === 0)
  if (root) {
    add(root, -1)
  }
  const own = root ? value(root) : 0
  return {
    start: d.first,
    end: d.last,
    lanes,
    activity: d.activity,
    idle: d.idle,
    at: warpTime(d.first, d.last, d.idle),
    own,
    subagents: total - own,
    total,
  }
}
