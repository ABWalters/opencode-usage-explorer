import type { Database } from "bun:sqlite"
import type { Notice } from "../../../model/cache-rule.ts"
import { shellGroup } from "../../../model/tools/shell-group.ts"
import { isRecord } from "../../../shared/record.ts"
import type {
  AgentRow,
  Entry,
  Request,
  Session,
  ToolUse,
} from "../../../model/drivers-report/types.ts"
import { COUNTED_FROM, COUNTED_WHERE, rangeParams, tokenCount } from "../usage-sql.ts"
import type { Range } from "../usage-sql.ts"

/** The sessions to read: which of them, on top of having a counted request in the range. */
type SessionFilter = {
  agent?: string
  roots: boolean
  /** Leave out sessions whose directory starts with this. */
  excludeDirectory?: string
}

const CANDIDATES = `SELECT DISTINCT m.session_id AS id, sv.parent_id AS parent
  FROM ${COUNTED_FROM}
  WHERE ${COUNTED_WHERE} AND m.time_created >= ? AND m.time_created <= ?
    AND json_extract(m.data, '$.tokens') IS NOT NULL`

function candidates(db: Database, range: Range, filter: SessionFilter) {
  const where: Array<string> = []
  const params: Array<string | number> = [...rangeParams(range)]
  if (filter.agent !== undefined) {
    where.push("json_extract(m.data, '$.agent') = ?")
    params.push(filter.agent)
  }
  if (filter.roots) {
    where.push("sv.parent_id IS NULL")
  }
  if (filter.excludeDirectory !== undefined) {
    where.push("instr(coalesce(sv.directory, ''), ?) <> 1")
    params.push(filter.excludeDirectory)
  }
  const sql = [CANDIDATES, ...where].join(" AND ")
  return db.query(sql).all(...params) as Array<{ id: string; parent: string | null }>
}

const text = (value: unknown) => (typeof value === "string" ? value : "")
const count = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0)
const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})
const list = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? value.filter(isRecord) : []

/** `execute` is named by the first tool its code calls, which is what tells the calls apart. */
const NESTED_TOOL = /tools(?:\.|\[["'])([\w$-]+)(?:["']\])?(?:(?:\.|\[["'])([\w$-]+))?/

function toolName(name: string, input: Record<string, unknown>): string {
  if (name === "shell" || name === "bash") {
    return `shell: ${shellGroup(text(input.command))}`
  }
  if (name === "execute") {
    const nested = NESTED_TOOL.exec(text(input.code))
    return nested ? `execute: ${[nested[1], nested[2]].filter(Boolean).join(".")}` : "execute"
  }
  return name
}

function toolUse(part: Record<string, unknown>): ToolUse {
  const state = record(part.state)
  const input = record(state.input)
  const exit = record(state.metadata).exit
  const name = text(part.name)
  return {
    name: toolName(name, input),
    inputChars: JSON.stringify(input).length,
    resultChars: list(state.content).reduce((sum, item) => sum + text(item.text).length, 0),
    failed: state.status === "error" || (typeof exit === "number" && exit !== 0),
    skill: name === "skill" && state.status !== "error" ? text(input.id) || null : null,
  }
}

function requestOf(
  data: Record<string, unknown>,
  parts: Array<Record<string, unknown>>,
  created: number,
): Request {
  const model = record(data.model)
  const tokens = record(data.tokens)
  const cache = record(tokens.cache)
  const inline = list(data.content)
  const content = inline.length > 0 ? inline : parts
  const chars = (type: string) =>
    content.reduce((sum, p) => (p.type === type ? sum + text(p.text).length : sum), 0)
  return {
    kind: "request",
    start: count(record(data.time).created) || created,
    model: `${text(model.providerID)}/${text(model.id)}`,
    variant: text(model.variant),
    agent: text(data.agent),
    finish: text(data.finish),
    input: count(tokens.input),
    cacheRead: count(cache.read),
    cacheWrite: count(cache.write),
    output: count(tokens.output),
    reasoning: count(tokens.reasoning),
    textChars: chars("text"),
    reasoningChars: chars("reasoning"),
    tools: content.filter((p) => p.type === "tool").map(toolUse),
  }
}

/** A notice's `[tag]`, which names its sender when its metadata does not. No other text is kept. */
const TAG = /^\[([a-z][a-z -]{0,30})\]/

/**
 * The notice a message gives the cache-miss rule, or null. The same mapping as the store's
 * `NOTICE` SQL, so both reports judge misses from the same evidence.
 */
function noticeOf(type: Entry["type"], metadata: Record<string, unknown>): Notice | null {
  switch (type) {
    case "compaction":
      return "compaction"
    case "model-switched":
      return "model"
    case "user":
      return "user"
    case "system":
      return text(metadata.notice) === "instructions" ? "instructions" : null
    case "synthetic": {
      const source = text(metadata.source)
      return source === "subagent" ? "subagent" : source === "shell" ? "background" : null
    }
  }
}

function entryOf(type: Entry["type"], at: number, data: Record<string, unknown>): Entry {
  const body = type === "compaction" ? text(data.summary) : text(data.text)
  const metadata = record(data.metadata)
  return {
    kind: "entry",
    at,
    type,
    source: text(metadata.source) || (TAG.exec(body)?.[1] ?? ""),
    notice: noticeOf(type, metadata),
    chars: body.length,
    skills: list(data.skills).map((s) => ({
      id: text(s.id) || text(s.name),
      chars: text(s.text).length,
    })),
  }
}

const ENTRIES: ReadonlySet<string> = new Set([
  "user",
  "synthetic",
  "system",
  "compaction",
  "model-switched",
])

type MessageRow = { id: string; type: string; at: number; data: string }

const MESSAGES = `SELECT m.id AS id, m.type AS type, m.time_created AS at, m.data AS data
  FROM ${COUNTED_FROM}
  WHERE m.session_id = ?
    AND (sv.fork_session_id IS NULL OR m.time_created >= sv.time_created)
  ORDER BY m.seq`

const PARTS = `SELECT message_id AS id, data FROM session_part
  WHERE session_id = ? ORDER BY message_id, ordinal`

const parse = (json: string) => record(JSON.parse(json))

function partsByMessage(db: Database, session: string) {
  const parts = new Map<string, Array<Record<string, unknown>>>()
  for (const row of db.query(PARTS).all(session) as Array<{ id: string; data: string }>) {
    const held = parts.get(row.id) ?? []
    held.push(parse(row.data))
    parts.set(row.id, held)
  }
  return parts
}

function itemsOf(db: Database, session: string): Session["items"] {
  const parts = partsByMessage(db, session)
  const items: Session["items"] = []
  for (const row of db.query(MESSAGES).all(session) as Array<MessageRow>) {
    if (row.type === "assistant") {
      const data = parse(row.data)
      if (isRecord(data.tokens)) {
        items.push(requestOf(data, parts.get(row.id) ?? [], row.at))
      }
    } else if (ENTRIES.has(row.type)) {
      items.push(entryOf(row.type as Entry["type"], row.at, parse(row.data)))
    }
  }
  return items
}

/** Each matching session with its whole history, since earlier messages fill later prompts. */
export function readDriverSessions(
  db: Database,
  range: Range,
  filter: SessionFilter,
): Array<Session> {
  return candidates(db, range, filter).map(({ id, parent }) => ({
    id,
    parent,
    items: itemsOf(db, id),
  }))
}

/** Every request in the range by agent, root or child, and model: what the scope is part of. */
export function readAgentTotals(db: Database, range: Range): Array<AgentRow> {
  return db
    .query(
      `SELECT coalesce(json_extract(m.data, '$.agent'), '') AS agent,
        sv.parent_id IS NULL AS root,
        json_extract(m.data, '$.model.providerID') AS provider,
        json_extract(m.data, '$.model.id') AS model, count(*) AS requests,
        sum(${tokenCount("$.tokens.input")}) AS input,
        sum(${tokenCount("$.tokens.cache.read")}) AS cacheRead,
        sum(${tokenCount("$.tokens.cache.write")}) AS cacheWrite,
        sum(${tokenCount("$.tokens.output")}) AS output,
        sum(${tokenCount("$.tokens.reasoning")}) AS reasoning
      FROM ${COUNTED_FROM}
      WHERE ${COUNTED_WHERE} AND m.time_created >= ? AND m.time_created <= ?
        AND json_extract(m.data, '$.tokens') IS NOT NULL
      GROUP BY 1, 2, 3, 4`,
    )
    .all(...rangeParams(range)) as Array<AgentRow>
}
