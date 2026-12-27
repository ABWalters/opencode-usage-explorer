import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addMessage, addRequest, addSession, NOW } from "./cache-fixture.ts"
import { createContextDb } from "./context-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { readContextSessions } from "../src/server/db/readers/context.ts"
import { MINUTE } from "../src/shared/time.ts"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

const at = (minutes: number) => NOW - minutes * MINUTE
const RANGE = { from: NOW - 7 * 24 * 60 * MINUTE, to: NOW }

/** Invented skill text, long enough that a missed count would show. */
const SKILL_TEXT = "Synthetic skill text for the reader test. ".repeat(10)

/**
 * - named: the session row says "build", but its first request names "explore"; the first user
 *   message invokes a skill, whose text belongs in the first message.
 * - interrupted: its first assistant message has no usage (an interrupted first step); the later
 *   request has usage, but the session is not measured.
 */
function fixture(): string {
  const temp = withTempDir("usage-context-reader-")
  cleanups.push(temp.cleanup)
  const path = join(temp.dir, "opencode.db")
  const db = createContextDb(path)

  addSession(db, "named", { created: at(500) })
  addMessage(db, "named", 1, "user", at(500), {
    text: "Plan the work",
    skills: [{ id: "delta", name: "delta", text: SKILL_TEXT, mention: "" }],
  })
  addRequest(db, "named", 2, {
    start: at(490),
    input: 1000,
    cacheRead: 0,
    cacheWrite: 0,
    agent: "explore",
  })

  addSession(db, "interrupted", { created: at(400) })
  addRequest(db, "interrupted", 1, {
    start: at(395),
    input: 0,
    cacheRead: 0,
    cacheWrite: 0,
    noTokens: true,
  })
  addRequest(db, "interrupted", 2, { start: at(390), input: 900, cacheRead: 0, cacheWrite: 0 })

  db.close()
  return path
}

describe("starting-context reader", () => {
  // covers: context.groups
  test("the agent is the first request's message agent, and the first message counts invoked skill text", () => {
    const db = new Database(fixture(), { readonly: true })
    try {
      const { sessions } = readContextSessions(db, RANGE)
      const named = sessions.find((s) => s.id === "named")
      expect(named).toBeDefined()
      expect(named?.agent).toBe("explore")
      expect(named?.firstMessageChars).toBe("Plan the work".length + SKILL_TEXT.length)
    } finally {
      db.close()
    }
  })

  // covers: context.measured-start
  test("a session whose first assistant message has no usage is unmeasured, even if a later one has usage", () => {
    const db = new Database(fixture(), { readonly: true })
    try {
      const { sessions, unmeasured } = readContextSessions(db, RANGE)
      expect(sessions.map((s) => s.id)).not.toContain("interrupted")
      expect(unmeasured).toBe(1)
    } finally {
      db.close()
    }
  })
})
