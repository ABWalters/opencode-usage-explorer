import { createHmac } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Database } from "bun:sqlite"
import { addMessage } from "./cache-fixture.ts"

/** The shell command the fixtures run. Tests check that its text is never printed. */
export const COMMAND = "pnpm test"

/** The hash the CLI prints for a command: a keyed HMAC, keyed by the file the CLI keeps. */
export const hashWith = (env: Record<string, string>, label: string) =>
  createHmac(
    "sha256",
    readFileSync(join(env.XDG_CACHE_HOME ?? "", "usage-explorer", "tool-hash.key")),
  )
    .update(label)
    .digest("hex")
    .slice(0, 12)

export type Assistant = {
  start: number
  completed: number
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
  cost: number
  agent?: string
  provider?: string
  model?: string
  /** The effort OpenCode recorded for the message; omitted when not given. */
  variant?: string
  /** When the first token arrived; omitted when not given, as OpenCode omits it sometimes. */
  firstToken?: number
  /** The message's finish reason; `stop` when not given. */
  finish?: string
  content?: Array<unknown>
}

/** An assistant message with its tokens, cost, agent and inline tool calls. */
export function assistant(db: Database, session: string, seq: number, opts: Assistant) {
  addMessage(db, session, seq, "assistant", opts.start, {
    time: {
      created: opts.start,
      completed: opts.completed,
      ...(opts.firstToken === undefined ? {} : { firstToken: opts.firstToken }),
    },
    model: {
      providerID: opts.provider ?? "anthropic",
      id: opts.model ?? "opus",
      ...(opts.variant === undefined ? {} : { variant: opts.variant }),
    },
    agent: opts.agent ?? "build",
    finish: opts.finish ?? "stop",
    cost: opts.cost,
    tokens: {
      input: opts.input,
      output: opts.output,
      reasoning: 0,
      cache: { read: opts.cacheRead ?? 0, write: opts.cacheWrite ?? 0 },
    },
    content: opts.content ?? [],
  })
}

/**
 * A tool call as OpenCode stores it inline. Without `ms` the call never finished: it has a start
 * but no completion time.
 */
export const toolCall = (
  name: string,
  input: Record<string, unknown>,
  created: number,
  ms?: number,
) => ({
  type: "tool",
  name,
  state: { status: ms === undefined ? "running" : "completed", input },
  time:
    ms === undefined
      ? { created, ran: created }
      : { created, ran: created, completed: created + ms },
})

export const shell = (created: number, ms?: number, command = COMMAND) =>
  toolCall("shell", { command }, created, ms)

/** A subagent call, which covers the run time of the child session it started. */
export const subagentCall = (created: number, ms: number) => ({
  type: "tool",
  name: "subagent",
  state: {
    status: "completed",
    input: { agent: "explore", description: "Find the test setup" },
    metadata: { sessionID: "child" },
  },
  time: { created, ran: created, completed: created + ms },
})
