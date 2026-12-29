import type { Database } from "bun:sqlite"
import { clipLabel } from "../../../../model/tools/label.ts"
import { redactSecrets } from "../../../../model/tools/redact.ts"
import { checkOf } from "../../../../model/check-kind.ts"
import { waitKindOf } from "../../../../model/wait-kind.ts"
import { SHELL_TOOLS, SUBAGENT } from "../../../../model/tools/types.ts"
import type { ToolStatus } from "../../../../wire/tools.ts"
import type { ToolCallRow } from "../../../../model/tools/types.ts"
import { toolCallsSql } from "../../usage-sql.ts"

/** Characters of the input read in SQL, so huge edit or code inputs are never sent to JS. */
const LABEL_SQL_MAX = 700

/** The detail mode's default SQL cut: a command is kept up to this many characters. */
const DETAIL_SQL_MAX = 4000

/** The default clip of a label or detail text in detail mode, in characters. */
const DETAIL_LABEL_MAX = 300

export type RawReadOptions = {
  /**
   * Adds the fields the event report needs: the assistant message, the edited path, the changed
   * line count, the input's true length and the error text. The default read leaves them out.
   */
  detail?: boolean
  /**
   * The SQL cut of an input label, in characters; null reads it whole. Defaults to 700, or 4000 in
   * detail mode. A cut label can hide a secret that straddles it, so the event report asks for
   * null when the user wants the whole text.
   */
  readMax?: number | null
  /** The JS clip of a detail label, path and error, in characters; null keeps them whole. */
  labelMax?: number | null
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
  spilled: number | null
  label: unknown
  command: unknown
  workdir: unknown
  inputLen: number | null
  agent: unknown
  path: unknown
  changed: number | null
  error: unknown
}

/** A line count for a text value in SQL: 0 for null or empty, else one more than its newlines. */
const lines = (expr: string) =>
  `CASE WHEN ${expr} IS NULL OR ${expr} = '' THEN 0 ELSE length(${expr}) - length(replace(${expr}, char(10), '')) + 1 END`

/**
 * The start of the header the tool-budget plugin puts on a shell result it saved to a file. The
 * result the model saw is that header and the tail, so its `chars` are the tokens it cost.
 */
const SPILL_HEADER = "[output spilled:"

const INPUT = (name: string) => `json_extract(t.value, '$.state.input.${name}')`

/**
 * Added plus deleted lines of every file an edit or patch touched, from the metadata's `files`
 * list (one entry per file, each with `additions` and `deletions`). Null when there is no list.
 */
const FILES_CHANGED = `(SELECT sum(json_extract(f.value, '$.additions') + json_extract(f.value, '$.deletions'))
  FROM json_each(t.value, '$.state.metadata.files') f)`

/** The file an edit or patch names first in its metadata; a call that touches several reports the first. */
const FILES_FILE = `json_extract(t.value, '$.state.metadata.files[0].file')`

/**
 * The detail columns: what an edit changed, where, and why a call failed. An edit's and a patch's
 * changed count is the added plus deleted lines of their metadata files. A write has no file list
 * in OpenCode's data, so its count is the lines it wrote; an edit without a file list falls back to
 * the lines in its input.
 */
const DETAIL_COLUMNS = `t.message AS message,
  coalesce(${INPUT("filePath")}, ${INPUT("path")}, ${FILES_FILE}) AS path,
  CASE json_extract(t.value, '$.name')
    WHEN 'edit' THEN coalesce(${FILES_CHANGED}, ${lines(INPUT("oldString"))} + ${lines(INPUT("newString"))})
    WHEN 'write' THEN ${lines(INPUT("content"))}
    WHEN 'patch' THEN coalesce(${FILES_CHANGED}, 0)
    ELSE NULL END AS changed,
  coalesce(json_extract(t.value, '$.state.error.message'), json_extract(t.value, '$.state.error')) AS error,`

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
  (SELECT coalesce(max(json_extract(c.value, '$.text') LIKE '${SPILL_HEADER}%'), 0)
    FROM json_each(t.value, '$.state.content') c) AS spilled,
  __LABEL__ AS label,
  json_extract(t.value, '$.state.input.command') AS command,
  json_extract(t.value, '$.state.input.workdir') AS workdir,
  __INPUT_LEN__ AS inputLen
  FROM (__CALLS__) t
  WHERE json_extract(t.value, '$.type') = 'tool'
  ORDER BY at`

/** The label expression: the call's command, path, pattern, URL, query or task, uncut. */
const LABEL_EXPR = `coalesce(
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

/** The label expression, cut to `max` characters in SQL unless the cut is null. */
function labelSql(max: number | null): string {
  return max === null ? LABEL_EXPR : `substr(${LABEL_EXPR}, 1, ${max})`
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

/** A clip in characters, or no clip when it is null. */
const clipTo = (max: number | null) => (max === null ? Number.POSITIVE_INFINITY : max)

function rowOf(r: Raw, u: number, clip: number | null, detail: boolean): ToolCallRow {
  const name = r.name ?? ""
  const { status, exit } = statusOf(r)
  const sub = name === SUBAGENT && typeof r.sub === "string" ? r.sub : undefined
  const child = name === SUBAGENT && typeof r.child === "string" && r.child ? r.child : undefined
  const label = clipLabel(redactSecrets(String(r.label ?? "")), clipTo(clip))
  // The check is read from the whole command, not the label, which the SQL may have cut.
  const check = SHELL_TOOLS.has(name)
    ? checkOf(
        redactSecrets(typeof r.command === "string" ? r.command : label),
        typeof r.workdir === "string" ? r.workdir : undefined,
      )
    : undefined
  // The wait is read from the whole command too, for the same reason.
  const wait = SHELL_TOOLS.has(name)
    ? waitKindOf(redactSecrets(typeof r.command === "string" ? r.command : label))
    : null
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
    ...(r.spilled === 1 ? { spilled: true } : {}),
    status,
    ...(exit !== undefined ? { exit } : {}),
    ...(check !== undefined ? { check } : {}),
    ...(wait !== null ? { wait } : {}),
    ...(child !== undefined ? { child } : {}),
    ...(typeof r.agent === "string" ? { agent: r.agent } : {}),
    ...(typeof r.completed === "number" ? {} : { unfinished: true }),
    ...(detail ? detailOf(r, clip) : {}),
  }
}

/** The detail fields of a row. A path or error is masked and clipped like a label. */
function detailOf(r: Raw, clip: number | null): Partial<ToolCallRow> {
  const message = typeof r.message === "string" ? { message: r.message } : {}
  const inputChars = typeof r.inputLen === "number" ? { inputChars: r.inputLen } : {}
  const path =
    typeof r.path === "string" && r.path !== ""
      ? { path: clipLabel(redactSecrets(r.path), clipTo(clip)) }
      : {}
  const changed = typeof r.changed === "number" ? { changedLines: r.changed } : {}
  const error =
    typeof r.error === "string" && r.error !== ""
      ? { error: clipLabel(redactSecrets(r.error), clipTo(clip)) }
      : {}
  return { ...message, ...inputChars, ...path, ...changed, ...error }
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
  const cut =
    options.readMax === undefined ? (detail ? DETAIL_SQL_MAX : LABEL_SQL_MAX) : options.readMax
  const clip =
    options.labelMax === undefined
      ? detail
        ? DETAIL_LABEL_MAX
        : DETAIL_LABEL_MAX
      : options.labelMax
  const sql = SQL.replace("__DETAIL__", detail ? DETAIL_COLUMNS : "")
    .replace("__LABEL__", labelSql(cut))
    .replace("__INPUT_LEN__", detail ? `length(${LABEL_EXPR})` : "NULL")
    .replace("__CALLS__", toolCallsSql(marks))
  const raw = db.query(sql).all(...ids, ...ids) as Array<Raw>
  return raw.map((r) => rowOf(r, unitOf.get(r.session) as number, clip, detail))
}
