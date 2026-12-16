import { MINUTE, QUARTER } from "../src/shared/time.ts"
import type { Call } from "../src/model/tools/types.ts"
import { fixture } from "./server-fixture.ts"

export const part = (name: string, state: unknown, extra: Record<string, unknown> = {}) => ({
  type: "tool",
  name,
  ...extra,
  state,
})
export const timed = (created: number, ms: number) => ({
  created,
  ran: created,
  completed: created + ms,
})

/** A root (build) with a subagent (explore) that has one message of usage. */
export function breakdownTree() {
  const f = fixture([
    ["root", "", "Root", "build", "900"],
    ["kid", "root", "Kid", "explore", "1000"],
  ])
  f.db.run("UPDATE session_v2 SET parent_id = NULL WHERE parent_id = ''")
  f.msg("root", "assistant", 1000, {
    content: [
      part(
        "shell",
        { status: "completed", input: { command: "pnpm test" }, content: [{ text: "0123456789" }] },
        { time: timed(1000, 5000) },
      ),
      part(
        "shell",
        {
          status: "completed",
          input: { command: "git status" },
          content: [{ text: "x".repeat(1000) }],
        },
        { time: timed(2000, 50) },
      ),
      part(
        "shell",
        { status: "completed", input: { command: "sleep 999" }, metadata: { timeout: true } },
        { time: timed(3000, 120_000) },
      ),
      part(
        "read",
        {
          status: "completed",
          input: { filePath: "a/b.ts" },
          content: [{ text: "y".repeat(4000) }],
        },
        { time: timed(4000, 3) },
      ),
      part(
        "subagent",
        {
          status: "completed",
          input: { agent: "explore", description: "Dig" },
          metadata: { sessionID: "kid" },
        },
        { time: timed(5000, QUARTER) },
      ),
      part(
        "subagent",
        {
          status: "completed",
          input: { agent: "explore", description: "Dig more" },
          metadata: { sessionID: "kid" },
        },
        { time: timed(6000, MINUTE) },
      ),
    ],
  })
  f.msg("kid", "assistant", 1200, {
    model: { providerID: "anthropic", id: "opus" },
    cost: 0.5,
    tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 880, write: 0 } },
    time: { completed: 61_000 },
  })
  return f.db
}

/** The same six calls, hand-built as the server should read them (ids oldest first). */
export const expected: Call[] = [
  {
    id: 0,
    tool: "shell",
    group: "pnpm test",
    label: "pnpm test",
    at: 1000,
    ms: 5000,
    tok: 68,
    cost: 0,
    status: "ok",
    agent: "build",
  },
  {
    id: 1,
    tool: "shell",
    group: "git status",
    label: "git status",
    at: 2000,
    ms: 50,
    tok: 474,
    cost: 0,
    status: "ok",
    agent: "build",
  },
  {
    id: 2,
    tool: "shell",
    group: "sleep",
    label: "sleep 999",
    at: 3000,
    ms: 120_000,
    tok: 64,
    cost: 0,
    status: "timeout",
    agent: "build",
  },
  {
    id: 3,
    tool: "read",
    group: ".ts",
    label: "a/b.ts",
    at: 4000,
    ms: 3,
    tok: 1704,
    cost: 0,
    status: "ok",
    agent: "build",
  },
  {
    id: 4,
    tool: "subagent",
    group: "explore",
    label: "Dig",
    at: 5000,
    ms: 30_000,
    tok: 500,
    cost: 0.25,
    status: "ok",
    agent: "build",
  },
  {
    id: 5,
    tool: "subagent",
    group: "explore",
    label: "Dig more",
    at: 6000,
    ms: 30_000,
    tok: 500,
    cost: 0.25,
    status: "ok",
    agent: "build",
  },
]
