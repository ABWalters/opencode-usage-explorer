import type { Database } from "bun:sqlite"
import { clipLabel } from "../../../../model/tools/label.ts"
import { redactSecrets } from "../../../../model/tools/redact.ts"
import { SUBAGENT } from "../../../../model/tools/types.ts"
import type { ToolStatus } from "../../../../wire/tools.ts"
import type { ToolCallRow } from "../../../../model/tools/types.ts"
import { toolCallsSql } from "../../usage-sql.ts"

/** Characters of the input read in SQL, so huge edit or code inputs are never sent to JS. */
const LABEL_SQL_MAX = 700

/** The detail mode reads longer inputs: a command is kept up to this many characters. */
const DETAIL_SQL_MAX = 4000

/** The label's default clip in detail mode, and the clip of a labelled row in the default mode. */
const DETAIL_LABEL_MAX = 300

export type RawReadOptions = {
  /**
   * Adds the fields the event report needs: the assistant message, the edited path, the changed
   * line count of an edit or write, and the error text. The default read leaves them out.
   */
  detail?: boolean
  /** The label's clip in detail mode, in characters. Defaults to 300. */
  labelMax?: number
}

type Raw = {
  session: string
  message: string
  name: string | null
  status: string | null
  at: number
  ran: number | null
  completed: number | null
  exit: unknown
  timeout: unknown
  child: unknown
  sub: unknown
  chars: number
  label: unknown
  agent: unknown
  path: unknown
  changed: number | null
  error: unknown
}

/** A line count for a text value in SQL: 0 for null or empty, else one more than its newlines. */
const lines = (expr: string) =>
  `CASE WHEN ${expr} IS NULL OR ${expr} = '' THEN 0 ELSE length(${expr}) - length(replace(${expr}, char(10), '')) + 1 END`

const INPUT = (name: string) => `json_extract(t.value, '$.state.input.${name}')`

/** The detail columns: what an edit changed, where, and why a call failed. */
const DETAIL_COLUMNS = `t.message AS message,
  coalesce(${INPUT("filePath")}, ${INPUT("path")}) AS path,
  CASE json_extract(t.value, '$.name')
    WHEN 'edit' THEN ${lines(INPUT("oldString"))} + ${lines(INPUT("newString"))}
    WHEN 'write' THEN ${lines(INPUT("content"))}
    ELSE NULL END AS changed,
  json_extract(t.value, '$.state.error') AS error,`

/** One row per tool call of the tree's assistant messages, oldest first. */
const SQL = `SELECT t.session AS session, t.agent AS agent,
  __DETAIL__
  json_extract(t.value, '$.name') AS name,
  json_extract(t.value, '$.state.status') AS status,
  coalesce(json_extract(t.value, '$.time.created'), t.created) AS at,
  json_extract(t.value, '$.time.ran') AS ran,
  json_extract(t.value, '$.time.completed') AS completed,
  json_extract(t.value, '$.state.metadata.exit') AS exit,
  json_extract(t.value, '$.state.metadata.timeout') AS timeout,
  json_extract(t.value, '$.state.metadata.sessionID') AS child,
  json_extract(t.value, '$.state.input.agent') AS sub,
  (SELECT coalesce(sum(length(json_extract(c.value, '$.text'))), 0)
    FROM json_each(t.value, '$.state.content') c) AS chars,
  __LABEL__ AS label
  FROM (__CALLS__) t
  WHERE json_extract(t.value, '$.type') = 'tool'
  ORDER BY at`

/** The label expression, cut to `max` characters in SQL when a cut is given. */
function labelSql(max: number | undefined): string {
  const expr = `coalesce(
    CASE WHEN json_extract(t.value, '$.name') = 'subagent'
      THEN json_extract(t.value, '$.state.input.description') END,
    json_extract(t.value, '$.state.input.command'),
    json_extract(t.value, '$.state.input.path'),
    json_extract(t.value, '$.state.input.filePath'),
    json_extract(t.value, '$.state.input.url'),
    json_extract(t.value, '$.state.input.pattern'),
    json_extract(t.value, '$.state.input.query'),
    json_extract(t.value, '$.state.input.description'),
    json_extract(t.value, '$.state.input.id'),
    json_extract(t.value, '$.state.input.code')
  )`
  return max === undefined ? expr : `substr(${expr}, 1, ${max})`
}

/** Ok, a timeout, or an error: a failed state, a timeout flag, or a non-zero exit code. */
function statusOf(r: Raw): { status: ToolStatus; exit?: number } {
  const exit = typeof r.exit === "number" && r.exit !== 0 ? r.exit : undefined
  if (r.status === "error") {
    return { status: "error", exit }
  }
  if (r.timeout) {
    return { status: "timeout", exit }
  }
  if (exit !== undefined) {
    return { status: "error", exit }
  }
  return { status: "ok" }
}

function rowOf(r: Raw, u: number, clip: number, detail: boolean): ToolCallRow {
  const name = r.name ?? ""
  const { status, exit } = statusOf(r)
  const sub = name === SUBAGENT && typeof r.sub === "string" ? r.sub : undefined
  const child = name === SUBAGENT && typeof r.child === "string" && r.child ? r.child : undefined
  const label = clipLabel(redactSecrets(String(r.label ?? "")), clip)
  const ms =
    typeof r.completed === "number" && typeof r.ran === "number" && r.completed > r.ran
      ? r.completed - r.ran
      : 0
  return {
    u,
    tool: name,
    label,
    ...(sub !== undefined ? { sub } : {}),
    at: r.at,
    ms,
    chars: Number(r.chars) || 0,
    status,
    ...(exit !== undefined ? { exit } : {}),
    ...(child !== undefined ? { child } : {}),
    ...(typeof r.agent === "string" ? { agent: r.agent } : {}),
    ...(typeof r.completed === "number" ? {} : { unfinished: true }),
    ...(detail ? detailOf(r) : {}),
  }
}

/** The detail fields of a row. A path or error is masked and cut like a label. */
function detailOf(r: Raw): Partial<ToolCallRow> {
  const message = typeof r.message === "string" ? { message: r.message } : {}
  const path =
    typeof r.path === "string" && r.path !== ""
      ? { path: clipLabel(redactSecrets(r.path), DETAIL_LABEL_MAX) }
      : {}
  const changed = typeof r.changed === "number" ? { changedLines: r.changed } : {}
  const error =
    typeof r.error === "string" && r.error !== ""
      ? { error: clipLabel(redactSecrets(r.error), DETAIL_LABEL_MAX) }
      : {}
  return { ...message, ...path, ...changed, ...error }
}

/**
 * The raw calls of the sessions `ids` (a tree, root first; `ToolCallRow.u` indexes it), oldest
 * first. Secrets are masked and labels cut here, so nothing unmasked leaves the database layer.
 */
export function readToolRows(
  db: Database,
  ids: Array<string>,
  options: RawReadOptions = {},
): Array<ToolCallRow> {
  const detail = options.detail === true
  const unitOf = new Map(ids.map((id, i) => [id, i]))
  const marks = ids.map(() => "?").join(",")
  const cut = detail ? DETAIL_SQL_MAX : LABEL_SQL_MAX
  const clip = detail ? (options.labelMax ?? DETAIL_LABEL_MAX) : DETAIL_LABEL_MAX
  const sql = SQL.replace("__DETAIL__", detail ? DETAIL_COLUMNS : "")
    .replace("__LABEL__", labelSql(cut))
    .replace("__CALLS__", toolCallsSql(marks))
  const raw = db.query(sql).all(...ids, ...ids) as Array<Raw>
  return raw.map((r) => rowOf(r, unitOf.get(r.session) as number, clip, detail))
}
