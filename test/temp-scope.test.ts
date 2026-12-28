import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { assistant } from "./session-tree-kit.ts"
import { executeUsage } from "../src/standalone/usage-command.ts"
import { executeSessions } from "../src/standalone/sessions-command.ts"
import { executeCache } from "../src/standalone/cache-command.ts"
import { executeSession } from "../src/standalone/session-command.ts"

/**
 * `work` runs in a project directory with 100 tokens; `scratch` runs in /tmp with 900. The temp
 * rule leaves `scratch` out of every store report unless `--include-temp` is given.
 */
function fixture() {
  const temp = withTempDir("temp-scope-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "work", { created: at(200), project: "/work/alpha" })
  addSession(db, "scratch", { created: at(190), project: "/tmp/eval" })
  db.run("UPDATE session_v2 SET directory = '/tmp/eval' WHERE id = 'scratch'")
  assistant(db, "work", 1, { start: at(100), completed: at(99), input: 100, output: 0, cost: 0.1 })
  assistant(db, "scratch", 1, {
    start: at(100),
    completed: at(99),
    input: 900,
    output: 0,
    cost: 0.9,
  })
  db.close()
  return { source, env, cleanup: temp.cleanup }
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

function made() {
  const f = fixture()
  cleanups.push(f.cleanup)
  return f
}

describe("temp directories: left out of every store report by default", () => {
  // covers: temp.usage
  test("usage leaves temp sessions out, counts them, and --include-temp puts them back", async () => {
    const { source, env } = made()
    const left = json<{ totals: { tokens: number }; excluded: { temporaryDirectory: number } }>(
      (await executeUsage(["--json", "--database", source], NOW, env)).stdout,
    )
    expect(left.totals.tokens).toBe(100)
    expect(left.excluded).toEqual({ temporaryDirectory: 1 })
    const all = json<{ totals: { tokens: number }; excluded: { temporaryDirectory: number } }>(
      (await executeUsage(["--json", "--include-temp", "--database", source], NOW, env)).stdout,
    )
    expect(all.totals.tokens).toBe(1000)
    expect(all.excluded).toEqual({ temporaryDirectory: 0 })
  })

  test("usage prints the excluded count in text", async () => {
    const { source, env } = made()
    const text = (await executeUsage(["--database", source], NOW, env)).stdout
    expect(text).toContain(
      "Excluded: 1 session in system temp directories (--include-temp counts them)",
    )
  })

  // covers: temp.sessions
  test("sessions leaves temp trees out and counts them", async () => {
    const { source, env } = made()
    const report = json<{
      sessions: Array<{ id: string }>
      excluded: { temporaryDirectory: number }
    }>((await executeSessions(["--json", "--database", source], NOW, env)).stdout)
    expect(report.sessions.map((tree) => tree.id)).toEqual(["work"])
    expect(report.excluded).toEqual({ temporaryDirectory: 1 })
    const withTemp = json<{ sessions: Array<{ id: string }> }>(
      (await executeSessions(["--json", "--include-temp", "--database", source], NOW, env)).stdout,
    )
    expect(withTemp.sessions.map((tree) => tree.id).sort()).toEqual(["scratch", "work"])
  })

  // covers: temp.cache
  test("cache leaves temp sessions out, counts them, and says so", async () => {
    const { source, env } = made()
    const report = json<{ excluded: { temporaryDirectory: number } }>(
      (await executeCache(["--json", "--database", source], NOW, env)).stdout,
    )
    expect(report.excluded).toEqual({ temporaryDirectory: 1 })
    const text = (await executeCache(["--database", source], NOW, env)).stdout
    expect(text).toContain("Excluded: 1 session in system temp directories")
  })

  // covers: temp.session
  test("a session in a temp directory has no tree in the default report, and --include-temp shows it", async () => {
    const { source, env } = made()
    const left = json<{
      sessions: Array<{ id: string }>
      excluded: { temporaryDirectory: number }
    }>(
      (await executeSession(["scratch", "--all", "--json", "--database", source], NOW, env)).stdout,
    )
    expect(left.sessions).toEqual([])
    expect(left.excluded).toEqual({ temporaryDirectory: 1 })
    const shown = json<{ sessions: Array<{ id: string }> }>(
      (
        await executeSession(
          ["scratch", "--all", "--include-temp", "--json", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(shown.sessions.map((member) => member.id)).toEqual(["scratch"])
  })
})
