import type { Database } from "bun:sqlite"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createUsage } from "../src/server/usage.ts"
import type { SessionsRequest } from "../src/types.ts"

export const HOUR = 3_600_000
export const DAY = 24 * HOUR

/**
 * The readers as the RPC exposes them, on an in-memory fixture: it is written to a temporary file
 * (the Worker opens files), read once with the cache off, and the file is removed.
 */
async function withUsage<T>(
  db: Database,
  now: number,
  run: (usage: ReturnType<typeof createUsage>) => Promise<T>,
) {
  const dir = mkdtempSync(join(tmpdir(), "token-usage-kit-"))
  const path = join(dir, "opencode.db")
  writeFileSync(path, db.serialize())
  const usage = createUsage({
    path,
    now: () => now,
    cache: { enabled: false },
    listModels: async () => [],
  })
  try {
    return await run(usage)
  } finally {
    usage.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

export const totalsAt = (db: Database, now: number, tz?: string) =>
  withUsage(db, now, (u) => u.totals({ tz, now }))

export const sessionsAt = (db: Database, now: number, req: SessionsRequest) =>
  withUsage(db, now, (u) => u.sessions(req))
