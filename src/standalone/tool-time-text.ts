import { fmtMs } from "../model/duration.ts"
import type { ToolTime } from "../model/tool-time.ts"
import { localTimeAt } from "../model/zone.ts"

/** A run time as text, or a dash for a call that never finished. */
const run = (ms: number | null) => (ms === null ? "–" : fmtMs(ms))

/**
 * The tool-time block of `drivers --tool-time`: run time per tool, the slowest calls, and repeated
 * shell commands by keyed hash. A command shows only its program and subcommand; arguments, paths,
 * values and session titles are never printed.
 */
export function toolTimeText(tool: ToolTime, timeZone: string, limit: number): string {
  const cut = (rows: Array<unknown>) =>
    rows.length > limit ? [`(${rows.length - limit} more rows; see --limit)`] : []
  const lines = [
    "",
    `Tool time: ${tool.calls.toLocaleString("en-US")} calls · ${fmtMs(tool.totalMs)} run time · ${tool.unfinished.toLocaleString("en-US")} unfinished`,
    `Question wait (a wait for the user, not tool time): ${fmtMs(tool.questionMs)}`,
    "",
    ["Tool", "Calls", "Run time", "Longest", "Errors", "Unfinished"].join("\t"),
    ...tool.byTool
      .slice(0, limit)
      .map((row) =>
        [
          row.tool,
          row.calls.toLocaleString("en-US"),
          fmtMs(row.totalMs),
          fmtMs(row.maxMs),
          row.errors.toLocaleString("en-US"),
          row.unfinished.toLocaleString("en-US"),
        ].join("\t"),
      ),
    ...cut(tool.byTool),
    "",
    "Slowest calls",
    ["Session", "Started", "Tool", "Command", "Run time", "Status"].join("\t"),
    ...tool.slowest.map((call) =>
      [
        call.session,
        `${localTimeAt(Date.parse(call.startedAt), timeZone).date} ${localTimeAt(Date.parse(call.startedAt), timeZone).time}`,
        call.tool,
        call.command ?? "–",
        run(call.runMs),
        call.status,
      ].join("\t"),
    ),
    "",
    "Repeated shell commands (only the program and subcommand are shown; the hash is a keyed SHA-256 prefix that groups identical commands)",
    ["Tool", "Command", "Hash", "Calls", "Run time"].join("\t"),
    ...tool.repeated.map((repeat) =>
      [
        repeat.tool,
        repeat.command ?? "–",
        repeat.hash,
        repeat.calls.toLocaleString("en-US"),
        fmtMs(repeat.totalMs),
      ].join("\t"),
    ),
  ]
  if (tool.repeated.length === 0) {
    lines.push("(none)")
  }
  return `${lines.join("\n")}\n`
}
