import { join } from "node:path"
import { addRequest, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { DAY, MINUTE } from "../src/shared/time.ts"

/**
 * A small OpenCode database for the store commands, with every number known by hand. Times are
 * relative to `NOW` (20 Dec 2026, 12:00 UTC). Titles and paths are invented.
 *
 * - `root` (project /work/alpha) has two requests inside 7 days; its subagent `child` has one.
 * - `beta` (project /work/beta) has one large request, and `orphan` has no project row.
 * - `old` (project /work/alpha) is 40 days old, outside the 30-day window.
 */
export const at = (minutesAgo: number) => NOW - minutesAgo * MINUTE

/** Expected tokens and recorded cost by session tree, inside the last 7 days. */
export const EXPECTED = {
  modelTokens: 13_880,
  modelUsd: 0.885,
  rootTreeTokens: 4870,
  rootTreeUsd: 0.875,
  betaTokens: 9000,
  orphanTokens: 10,
  oldTokens: 700,
  oldUsd: 0.2,
}

export function storeFixture() {
  const temp = withTempDir("usage-store-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(600), project: "/work/alpha" })
  addSession(db, "child", { parent: "root", created: at(580), project: "/work/alpha" })
  addSession(db, "beta", { created: at(500), project: "/work/beta" })
  addSession(db, "orphan", { created: at(400) })
  addSession(db, "old", { created: NOW - 40 * DAY, project: "/work/alpha" })
  addRequest(db, "root", 1, {
    start: at(590),
    input: 1000,
    cacheRead: 0,
    cacheWrite: 500,
    output: 100,
    provider: "anthropic",
    model: "opus",
    agent: "build",
    cost: 0.5,
  })
  addRequest(db, "root", 2, {
    start: at(300),
    input: 800,
    cacheRead: 2000,
    cacheWrite: 0,
    output: 50,
    provider: "anthropic",
    model: "opus",
    agent: "build",
    cost: 0.25,
  })
  addRequest(db, "child", 1, {
    start: at(580),
    input: 400,
    cacheRead: 0,
    cacheWrite: 0,
    output: 20,
    provider: "openai",
    model: "gpt",
    agent: "explore",
    cost: 0.125,
  })
  addRequest(db, "beta", 1, {
    start: at(500),
    input: 9000,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    provider: "openai",
    model: "gpt",
    agent: "build",
    cost: 0.01,
  })
  addRequest(db, "orphan", 1, {
    start: at(400),
    input: 10,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    provider: "anthropic",
    model: "opus",
    agent: "build",
    cost: 0,
  })
  addRequest(db, "old", 1, {
    start: NOW - 40 * DAY,
    input: 700,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    provider: "anthropic",
    model: "opus",
    agent: "build",
    cost: 0.2,
  })
  db.close()
  return { dir: temp.dir, source, env, cleanup: temp.cleanup }
}

/** Parses one JSON line the commands print. */
export const json = <T>(stdout: string) => JSON.parse(stdout) as T
