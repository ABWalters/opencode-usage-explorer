import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { addSession, NOW } from "./cache-fixture.ts"
import { EXPECTED, at, json, storeFixture } from "./usage-store-kit.ts"
import { executeSession } from "../src/standalone/session-command.ts"
import { executeSessions } from "../src/standalone/sessions-command.ts"
import { parseSessionArgs, parseSessionsArgs } from "../src/standalone/usage-args.ts"
import { UsageArgumentError } from "../src/standalone/period.ts"
import { StoreError } from "../src/server/db/store/sync.ts"

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

function fixture() {
  const made = storeFixture()
  cleanups.push(made.cleanup)
  return made
}

type Trees = {
  schemaVersion: number
  sort: string
  totals: { trees: number; requests: number; tokens: number; recordedUsd: number }
  sessions: Array<{
    id: string
    title: string | null
    project: string | null
    requests: number
    tokens: number
    recordedUsd: number
    resentTokens: number
    misses: number
    lastActive: string | null
  }>
  truncated: boolean
}

type Tree = {
  requested: string
  root: { id: string; title: string | null; project: string | null }
  totals: { sessions: number; requests: number; tokens: number; recordedUsd: number }
  sessions: Array<{
    id: string
    parentId: string | null
    title: string | null
    requests: number
    tokens: number
    recordedUsd: number
    lastActive: string | null
  }>
  truncated: boolean
}

const listing = async (args: Array<string>, env: Record<string, string>) =>
  json<Trees>((await executeSessions([...args, "--json"], NOW, env)).stdout)

describe("sessions lists session trees", () => {
  // covers: usage.cli-period, usage.cli-report-json
  test("by tokens, with each tree's root, project, title and totals", async () => {
    const { env, source } = fixture()
    const report = await listing(["--database", source], env)
    expect(report.schemaVersion).toBe(1)
    expect(report.sort).toBe("tokens")
    expect(report.sessions.map((tree) => tree.id)).toEqual(["beta", "root", "orphan"])
    expect(report.sessions[1]).toMatchObject({
      id: "root",
      title: "title of root",
      project: "/work/alpha",
      requests: 3,
      tokens: EXPECTED.rootTreeTokens,
    })
    expect(report.sessions[1]?.recordedUsd).toBeCloseTo(EXPECTED.rootTreeUsd, 9)
    expect(report.sessions[2]?.project).toBeNull()
    expect(report.totals).toMatchObject({ trees: 3, requests: 5, tokens: EXPECTED.modelTokens })
    expect(report.truncated).toBe(false)
  })

  test("--sort cost puts the costliest tree first", async () => {
    const { env, source } = fixture()
    const report = await listing(["--sort", "cost", "--database", source], env)
    expect(report.sessions.map((tree) => tree.id)).toEqual(["root", "beta", "orphan"])
  })

  test("--sort resent is non-increasing in re-sent tokens", async () => {
    const { env, source } = fixture()
    const report = await listing(["--sort", "resent", "--database", source], env)
    const resent = report.sessions.map((tree) => tree.resentTokens)
    expect(resent).toEqual([...resent].sort((a, b) => b - a))
  })

  test("--all includes the history past 30 days", async () => {
    const { env, source } = fixture()
    const report = await listing(["--all", "--database", source], env)
    expect(report.sessions.map((tree) => tree.id)).toEqual(["beta", "root", "old", "orphan"])
  })

  test("--limit cuts the rows and says so, but totals cover every tree", async () => {
    const { env, source } = fixture()
    const report = await listing(["--limit", "1", "--database", source], env)
    expect(report.sessions).toHaveLength(1)
    expect(report.truncated).toBe(true)
    expect(report.totals.trees).toBe(3)
  })

  test("a text listing names the sort, the totals and the rows", async () => {
    const { env, source } = fixture()
    const text = (await executeSessions(["--database", source], NOW, env)).stdout
    expect(text).toContain("Session trees by tokens · ")
    expect(text).toContain("Trees 3 · Requests 5 · Tokens 13,880")
    expect(text).toContain("root\ttitle of root\t/work/alpha\t3\t4,870")
  })

  test("a project change in OpenCode reaches the next listing", async () => {
    const { env, source } = fixture()
    await listing(["--database", source], env)
    const db = new Database(source)
    db.run("UPDATE project SET worktree = '/work/gamma' WHERE worktree = '/work/beta'")
    db.close()
    const report = await listing(["--database", source], env)
    expect(report.sessions.find((tree) => tree.id === "beta")?.project).toBe("/work/gamma")
  })
})

describe("session shows one session tree", () => {
  // covers: usage.cli-period-all
  test("the whole history by default, root first, subagents after it", async () => {
    const { env, source } = fixture()
    const report = json<Tree>(
      (await executeSession(["root", "--json", "--database", source], NOW, env)).stdout,
    )
    expect(report.requested).toBe("root")
    expect(report.root).toEqual({ id: "root", title: "title of root", project: "/work/alpha" })
    expect(report.sessions.map((member) => [member.id, member.parentId])).toEqual([
      ["root", null],
      ["child", "root"],
    ])
    expect(report.totals).toMatchObject({
      sessions: 2,
      requests: 3,
      tokens: EXPECTED.rootTreeTokens,
    })
    expect(report.totals.recordedUsd).toBeCloseTo(EXPECTED.rootTreeUsd, 9)
    expect(report.sessions[1]?.title).toBe("title of child")
    expect(report.truncated).toBe(false)
  })

  test("naming a subagent shows the whole tree that holds it", async () => {
    const { env, source } = fixture()
    const report = json<Tree>(
      (await executeSession(["child", "--json", "--database", source], NOW, env)).stdout,
    )
    expect(report.requested).toBe("child")
    expect(report.root.id).toBe("root")
    expect(report.totals.sessions).toBe(2)
  })

  test("a period narrows the usage, and members with no usage stay listed", async () => {
    const { env, source } = fixture()
    const report = json<Tree>(
      (
        await executeSession(
          ["root", "--from", "2026-12-19", "--to", "2026-12-19", "--json", "--database", source],
          NOW,
          env,
        )
      ).stdout,
    )
    expect(report.sessions.map((member) => member.id)).toEqual(["root", "child"])
    expect(report.totals).toMatchObject({ sessions: 2, requests: 0, tokens: 0 })
    expect(report.sessions.every((member) => member.lastActive === null)).toBe(true)
  })

  test("a text view names the tree and gives each session a row", async () => {
    const { env, source } = fixture()
    const text = (await executeSession(["root", "--database", source], NOW, env)).stdout
    expect(text).toContain("Session tree title of root · ")
    expect(text).toContain("child\troot\ttitle of child\t1\t420")
  })

  test("siblings are ordered by creation time, and no limit applies by default", async () => {
    const { env, source } = fixture()
    const db = new Database(source)
    // A later sibling with no usage: it still belongs to the tree and is listed.
    addSession(db, "sibling", { parent: "root", created: at(560) })
    db.close()
    const report = json<Tree>(
      (await executeSession(["root", "--json", "--database", source], NOW, env)).stdout,
    )
    expect(report.sessions.map((member) => member.id)).toEqual(["root", "child", "sibling"])
    expect(report.truncated).toBe(false)
  })

  test("a limit keeps the root and the requested session, and says it truncated", async () => {
    const { env, source } = fixture()
    const db = new Database(source)
    addSession(db, "sibling", { parent: "root", created: at(560) })
    db.close()
    const report = json<Tree>(
      (await executeSession(["sibling", "--limit", "1", "--json", "--database", source], NOW, env))
        .stdout,
    )
    expect(report.sessions.map((member) => member.id)).toEqual(["root", "sibling"])
    expect(report.totals.sessions).toBe(3)
    expect(report.truncated).toBe(true)
  })

  test("an ID the store does not hold is an error, not an empty tree", async () => {
    const { env, source } = fixture()
    await expect(executeSession(["missing", "--database", source], NOW, env)).rejects.toThrow(
      new StoreError('No session has the ID "missing" in OpenCode\'s data.'),
    )
  })
})

describe("sessions and session arguments", () => {
  test("a bad sort or a missing ID is an argument error", () => {
    expect(() => parseSessionsArgs(["--sort", "age"])).toThrow(UsageArgumentError)
    expect(() => parseSessionArgs([])).toThrow(UsageArgumentError)
    expect(() => parseSessionArgs(["--json"])).toThrow(UsageArgumentError)
  })

  test("session takes its period from the whole history unless one is given", () => {
    expect(parseSessionArgs(["root"]).period.all).toBe(true)
    expect(parseSessionArgs(["root", "--last", "1d"]).period.all).toBe(false)
  })
})
