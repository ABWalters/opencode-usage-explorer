import { fmtMs } from "../model/duration.ts"
import type { ToolTime } from "../model/tool-time.ts"
import { localTimeAt } from "../model/zone.ts"

/**
 * The tool-time block of `drivers --tool-time`: run time per tool, the slowest calls, and repeated
 * shell commands by hash. Command text, paths and session titles are never printed.
 */
export function toolTimeText(tool: ToolTime, timeZone: string, limit: number): string {
  const cut = (rows: Array<unknown>) =>
    rows.length > limit ? [`(${rows.length - limit} more rows; see --limit)`] : []
  const lines = [
    "",
    `Tool time: ${tool.calls.toLocaleString("en-US")} calls · ${fmtMs(tool.totalMs)} run time`,
    "",
    ["Tool", "Calls", "Run time", "Longest", "Errors"].join("\t"),
    ...tool.byTool
      .slice(0, limit)
      .map((row) =>
        [
          row.tool,
          row.calls.toLocaleString("en-US"),
          fmtMs(row.totalMs),
          fmtMs(row.maxMs),
          row.errors.toLocaleString("en-US"),
        ].join("\t"),
      ),
    ...cut(tool.byTool),
    "",
    "Slowest calls",
    ["Session", "Started", "Tool", "Run time", "Status"].join("\t"),
    ...tool.slowest.map((call) =>
      [
        call.session,
        localTimeAt(call.at, timeZone).time,
        call.tool,
        fmtMs(call.ms),
        call.status,
      ].join("\t"),
    ),
    "",
    "Repeated shell commands (command text is not printed; the hash is a SHA-256 prefix)",
    ["Tool", "Hash", "Calls", "Run time"].join("\t"),
    ...tool.repeated.map((repeat) =>
      [repeat.tool, repeat.hash, repeat.calls.toLocaleString("en-US"), fmtMs(repeat.totalMs)].join(
        "\t",
      ),
    ),
  ]
  if (tool.repeated.length === 0) {
    lines.push("(none)")
  }
  return `${lines.join("\n")}\n`
}
