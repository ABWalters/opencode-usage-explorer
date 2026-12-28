import { UNKNOWN_AGENT } from "../model/agent-key.ts"
import { elapsed, fmtMs } from "../model/duration.ts"
import { modelKey } from "../model/model-key.ts"
import { timelineOf } from "../model/session-timeline.ts"
import { clipInterval, isStaleRequest } from "../model/tree-wall.ts"
import type {
  TimelineEntry,
  TimelineEvent,
  TimelineRequest,
  TimelineTool,
} from "../model/session-timeline.ts"
import { localTimeAt } from "../model/zone.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import type { MemberEvent, MemberWork } from "../server/db/store/session-query.ts"
import type { TreeView } from "./session-members.ts"
import { syncedText } from "./sessions-command.ts"
import { windowedTools } from "./tree-activity.ts"
import { liveTitles } from "./store-read.ts"
import { compactionCostText, formatRecordedOrDash } from "./usd.ts"

/** The `session --timeline --json` schema, versioned from 1. */
const TIMELINE_SCHEMA_VERSION = 1

const isTimelineKind = (kind: string): kind is TimelineEvent["kind"] =>
  kind === "user" || kind === "subagent" || kind === "compaction"

/**
 * Store and source rows as the timeline model reads them, clipped to the period: times, names,
 * tokens and costs only. A stale request is left out, and a call that did not finish cleanly has
 * no run time, so it shows as unfinished.
 */
function timelineInputs(
  work: Array<MemberWork>,
  events: Array<MemberEvent>,
  calls: Array<SessionToolCall>,
  window: { from: number; to: number },
) {
  const requests: Array<TimelineRequest> = work.flatMap((r) => {
    const stale = isStaleRequest({ ms: r.ended - r.started, tokens: r.tokens, finish: r.finish })
    const span = stale ? null : clipInterval({ start: r.started, end: r.ended }, window)
    return span === null
      ? []
      : [
          {
            session: r.session_id,
            at: span.start,
            ended: span.end,
            agent: r.agent === "" ? UNKNOWN_AGENT : r.agent,
            model: modelKey(r.provider ?? "", r.model ?? ""),
            tokens: r.tokens,
            recordedUsd: r.cost,
          },
        ]
  })
  const timelineEvents: Array<TimelineEvent> = events.flatMap((e) => {
    if (!isTimelineKind(e.kind)) {
      return []
    }
    const span = clipInterval({ start: e.created, end: e.ended }, window)
    return span === null
      ? []
      : [
          {
            session: e.session_id,
            kind: e.kind,
            at: span.start,
            ended: span.end,
            tokens: e.tokens,
            recordedUsd: e.cost,
          },
        ]
  })
  const windowed = windowedTools(calls, window)
  const tools: Array<TimelineTool> = calls.map((c, k) => {
    const run = windowed[k]
    return {
      session: c.session,
      tool: c.tool,
      at: run?.at ?? c.at,
      ms: run?.ms ?? null,
      status: run?.ms === null ? "unfinished" : c.status,
    }
  })
  return { requests, events: timelineEvents, tools }
}

/**
 * Entries for the tree, with a child session's turns left out (see the timeline model). Times are
 * clipped to the tree's period.
 */
export function timelineEntries(
  view: Pick<TreeView, "members" | "period">,
  work: Array<MemberWork>,
  events: Array<MemberEvent>,
  calls: Array<SessionToolCall>,
): Array<TimelineEntry> {
  const children = new Set(view.members.filter((m) => m.parentId !== null).map((m) => m.id))
  const inputs = timelineInputs(work, events, calls, { from: view.period.from, to: view.period.to })
  return timelineOf(inputs.requests, inputs.events, inputs.tools, {
    isChild: (session) => children.has(session),
  })
}

/** The JSON form of one entry: the same fields, with its time as ISO text. */
const entryJson = (entry: TimelineEntry) => ({
  ...entry,
  at: new Date(entry.at).toISOString(),
})

/** A run time as text, or a dash for a call that never finished. */
const runText = (ms: number | null) => (ms === null ? "–" : fmtMs(ms))

/** The text row of one entry: local date and time, session, kind, a short detail and a duration. */
function rowOf(entry: TimelineEntry, timeZone: string): Array<string> {
  const { date, time } = localTimeAt(entry.at, timeZone)
  const when = `${date} ${time}`
  switch (entry.kind) {
    case "request":
      return [
        when,
        entry.session,
        "request",
        `${entry.model} · ${entry.agent} · ${entry.tokens.toLocaleString()} tokens · ${formatRecordedOrDash(entry.recordedUsd, entry.unpriced ? 1 : 0)}`,
        fmtMs(entry.durationMs),
      ]
    case "tool":
      return [
        when,
        entry.session,
        "tool",
        entry.status === "ok" ? entry.tool : `${entry.tool} (${entry.status})`,
        runText(entry.durationMs),
      ]
    case "question":
      return [
        when,
        entry.session,
        "question",
        entry.status === "ok" ? "waiting for the user" : `waiting for the user (${entry.status})`,
        runText(entry.durationMs),
      ]
    case "user":
      return [
        when,
        entry.session,
        "user",
        entry.waitMs > 0 ? `waited ${elapsed(entry.waitMs)} for the user` : "no wait",
        "",
      ]
    case "child":
      return [when, entry.session, "child", "subagent result", ""]
    case "compaction":
      return [
        when,
        entry.session,
        "compaction",
        `${entry.tokens.toLocaleString()} tokens · ${compactionCostText(entry.recordedUsd, 1)} recorded, outside the totals`,
        fmtMs(entry.durationMs),
      ]
  }
}

/** The text timeline: a header line, a table in time order, and a note when it was cut. */
function timelineText(view: {
  heading: string
  timeZone: string
  entries: Array<TimelineEntry>
  limit: number
}): string {
  const shown = view.entries.slice(0, view.limit)
  const lines = [
    view.heading,
    ["Time", "Session", "Kind", "Detail", "Duration"].join("\t"),
    ...shown.map((entry) => rowOf(entry, view.timeZone).join("\t")),
  ]
  if (view.entries.length === 0) {
    lines.push("", "Note: No requests, tool calls or notices in this period.")
  }
  if (view.entries.length > shown.length) {
    lines.push(
      "",
      `Note: Showing ${shown.length} of ${view.entries.length} entries. Use --limit to see more.`,
    )
  }
  return `${lines.join("\n")}\n`
}

/**
 * `session --timeline`: the tree's requests, tool calls, questions, user turns, child results and
 * compactions in time order, as text or as the version 1 JSON. `limit` keeps the first entries.
 * The header and the JSON root name the root's title and project path; no message text, tool
 * input or command text is printed.
 */
export function timelineStdout(options: {
  id: string
  json: boolean
  limit: number
  view: TreeView
  work: Array<MemberWork>
  events: Array<MemberEvent>
  sourcePath: string
  calls: Array<SessionToolCall>
}): { stdout: string; exitCode: number } {
  const { view } = options
  const { period } = view
  const titles = liveTitles(
    options.sourcePath,
    view.members.map((member) => member.id),
  )
  const entries = timelineEntries(view, options.work, options.events, options.calls)
  const shown = entries.slice(0, options.limit)
  const rootTitle = titles.get(view.root) || view.root
  const syncedAt = view.syncedAt === null ? null : new Date(view.syncedAt).toISOString()
  if (options.json) {
    const report = {
      schemaVersion: TIMELINE_SCHEMA_VERSION,
      requested: options.id,
      root: { id: view.root, title: titles.get(view.root) || null, project: view.rootProject },
      period: {
        from: period.fromDate,
        to: period.toDate,
        timeZone: period.timeZone,
        kind: period.kind,
      },
      syncedAt,
      entries: shown.map(entryJson),
      truncated: entries.length > shown.length,
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
  }
  const heading = `Timeline of session tree ${rootTitle} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${syncedText(syncedAt)}`
  return {
    stdout: timelineText({ heading, timeZone: period.timeZone, entries, limit: options.limit }),
    exitCode: 0,
  }
}
