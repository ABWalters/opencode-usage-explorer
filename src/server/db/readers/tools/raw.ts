import type { Database } from "bun:sqlite"
import { clipLabel } from "../../../../model/tools/label.ts"
import { redactSecrets } from "../../../../model/tools/redact.ts"
import { SUBAGENT } from "../../../../model/tools/types.ts"
import type { ToolStatus } from "../../../../wire/tools.ts"
import type { ToolCallRow } from "../../../../model/tools/types.ts"
import { toolCallsSql } from "../../usage-sql.ts"

/** Characters of the input read in SQL, so huge edit or code inputs are never sent to JS. */
const LABEL_SQL_MAX = 700

type Raw = {
  session: string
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
}

/** One row per tool call of the tree's assistant messages, oldest first. */
const SQL = `SELECT t.session AS session, t.agent AS agent,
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
  substr(coalesce(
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
  ), 1, ${LABEL_SQL_MAX}) AS label
  FROM (__CALLS__) t
  WHERE json_extract(t.value, '$.type') = 'tool'
  ORDER BY at`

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

function rowOf(r: Raw, u: number): ToolCallRow {
  const name = r.name ?? ""
  const { status, exit } = statusOf(r)
  const sub = name === SUBAGENT && typeof r.sub === "string" ? r.sub : undefined
  const child = name === SUBAGENT && typeof r.child === "string" && r.child ? r.child : undefined
  const label = clipLabel(redactSecrets(String(r.label ?? "")))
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
  }
}

/**
 * The raw calls of the sessions `ids` (a tree, root first; `ToolCallRow.u` indexes it), oldest
 * first. Secrets are masked and labels cut here, so nothing unmasked leaves the database layer.
 */
export function readToolRows(db: Database, ids: Array<string>): Array<ToolCallRow> {
  const unitOf = new Map(ids.map((id, i) => [id, i]))
  const marks = ids.map(() => "?").join(",")
  const sql = SQL.replace("__CALLS__", toolCallsSql(marks))
  const raw = db.query(sql).all(...ids, ...ids) as Array<Raw>
  return raw.map((r) => rowOf(r, unitOf.get(r.session) as number))
}
