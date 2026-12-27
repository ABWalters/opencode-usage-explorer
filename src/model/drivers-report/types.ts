/**
 * What the drivers report reads: each session as an ordered list of requests and the messages
 * that entered the context between them. Pure data; the reader decodes the database.
 */

import type { Notice } from "../cache-rule.ts"

export type ToolUse = {
  /** The tool, with the binary for `shell` and the first nested tool for `execute`. */
  name: string
  inputChars: number
  resultChars: number
  failed: boolean
  /** The skill id, for a `skill` call. */
  skill: string | null
}

export type Request = {
  kind: "request"
  /** Request start, ms. */
  start: number
  /** `provider/id`. */
  model: string
  variant: string
  agent: string
  finish: string
  input: number
  cacheRead: number
  cacheWrite: number
  output: number
  reasoning: number
  textChars: number
  reasoningChars: number
  tools: Array<ToolUse>
}

/** A message that is not a request. */
export type Entry = {
  kind: "entry"
  at: number
  type: "user" | "synthetic" | "system" | "compaction" | "model-switched"
  /** `metadata.source`, or the `[tag]` a notice starts with, or "". */
  source: string
  /** What the cache-miss rule takes from this message, or null when it is not evidence. */
  notice: Notice | null
  chars: number
  /** Skills attached to the message. */
  skills: Array<{ id: string; chars: number }>
}

export type Session = {
  id: string
  /** The parent session, or null for a root session. */
  parent: string | null
  /** The directory the session ran in, when the store kept it. */
  directory?: string | null
  items: Array<Request | Entry>
}

/** Sums of one agent's requests on one model, root or child sessions apart. */
export type AgentRow = {
  agent: string
  root: number
  provider: string
  model: string
  requests: number
  input: number
  cacheRead: number
  cacheWrite: number
  output: number
  reasoning: number
}
