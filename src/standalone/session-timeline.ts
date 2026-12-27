import { UNKNOWN_AGENT } from "../model/agent-key.ts"
import { elapsed, fmtMs } from "../model/duration.ts"
import { modelKey } from "../model/model-key.ts"
import { timelineOf } from "../model/session-timeline.ts"
import type {
  TimelineEntry,
  TimelineEvent,
  TimelineRequest,
  TimelineTool,
} from "../model/session-timeline.ts"
import { localTimeAt } from "../model/zone.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import type { MemberEvent, MemberRequest } from "../server/db/store/session-query.ts"
import type { TreeView } from "./session-members.ts"
import { syncedText } from "./sessions-command.ts"
import { liveTitles } from "./store-read.ts"
import { formatRecordedUsd } from "./usd.ts"

/** The `session --timeline --json` schema, versioned from 1. */
const TIMELINE_SCHEMA_VERSION = 1

const isTimelineKind = (kind: string): kind is TimelineEvent["kind"] =>
  kind === "user" || kind === "subagent" || kind === "compaction"

/** Store and source rows as the timeline model reads them: times, names, tokens and costs only. */
function timelineEntries(
  requests: Array<MemberRequest>,
  events: Array<MemberEvent>,
  calls: Array<SessionToolCall>,
): Array<TimelineEntry> {
  const timelineRequests: Array<TimelineRequest> = requests.map((r) => ({
    session: r.session_id,
    at: r.started,
    ended: r.ended,
    agent: r.agent === "" ? UNKNOWN_AGENT : r.agent,
    model: modelKey(r.provider ?? "", r.model ?? ""),
    tokens: r.tokens,
    recordedUsd: r.cost,
  }))
  const timelineEvents: Array<TimelineEvent> = events.flatMap((e) =>
    isTimelineKind(e.kind)
      ? [
          {
            session: e.session_id,
            kind: e.kind,
            at: e.created,
            tokens: e.tokens,
            recordedUsd: e.cost,
          },
        ]
      : [],
  )
  const timelineTools: Array<TimelineTool> = calls.map((c) => ({
    session: c.session,
    tool: c.tool,
    at: c.at,
    ms: c.ms,
    status: c.status,
  }))
  return timelineOf(timelineRequests, timelineEvents, timelineTools)
}

/** The text row of one entry: local clock time, session, kind, a short detail and a duration. */
function rowOf(entry: TimelineEntry, timeZone: string): Array<string> {
  const time = localTimeAt(entry.at, timeZone).time
  switch (entry.kind) {
    case "request":
      return [
        time,
        entry.session,
        "request",
        `${entry.model} · ${entry.agent} · ${entry.tokens.toLocaleString()} tokens · ${formatRecordedUsd(entry.recordedUsd)}${entry.unpriced ? " (unpriced)" : ""}`,
        fmtMs(entry.durationMs),
      ]
    case "tool":
      return [
        time,
        entry.session,
        "tool",
        entry.status === "ok" ? entry.tool : `${entry.tool} (${entry.status})`,
        fmtMs(entry.durationMs),
      ]
    case "user":
      return [
        time,
        entry.session,
        "user",
        entry.waitMs > 0 ? `waited ${elapsed(entry.waitMs)} for the user` : "no wait",
        "",
      ]
    case "child":
      return [time, entry.session, "child", "subagent result", ""]
    case "compaction":
      return [
        time,
        entry.session,
        "compaction",
        `${entry.tokens.toLocaleString()} tokens · ${formatRecordedUsd(entry.recordedUsd)} recorded, outside totals`,
        "",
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
 * `session --timeline`: the tree's requests, tool calls, user turns, child results and compactions
 * in time order, as text or as the version 1 JSON. `limit` keeps the first entries.
 */
export function timelineStdout(options: {
  id: string
  json: boolean
  limit: number
  view: TreeView
  sourcePath: string
  calls: Array<SessionToolCall>
}): { stdout: string; exitCode: number } {
  const { view } = options
  const { period } = view
  const titles = liveTitles(
    options.sourcePath,
    view.members.map((member) => member.id),
  )
  const entries = timelineEntries(view.requests, view.events, options.calls)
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
      entries: shown.map((entry) => ({ ...entry, at: new Date(entry.at).toISOString() })),
      truncated: entries.length > shown.length,
    }
    return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
  }
  const heading = `Timeline of session tree ${rootTitle} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${syncedText(syncedAt)}`
  return {
    stdout: timelineText({
      heading,
      timeZone: period.timeZone,
      entries,
      limit: options.limit,
    }),
    exitCode: 0,
  }
}
