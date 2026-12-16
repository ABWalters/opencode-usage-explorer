import type { Database } from "bun:sqlite"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { registerUsage, type ServerContext } from "../src/server/rpc.ts"
import { createUsage } from "../src/server/usage.ts"
import type { SessionsRequest } from "../src/types.ts"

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
    cache: NO_CACHE,
    listModels: async () => [],
  })
  try {
    return await run(usage)
  } finally {
    usage.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The cache off: nothing is read from or written to disk. */
export const NO_CACHE = { root: "", enabled: false }

export const totalsAt = (db: Database, now: number, tz?: string) =>
  withUsage(db, now, (u) => u.totals({ tz, now }))

export const sessionsAt = (db: Database, now: number, req: SessionsRequest) =>
  withUsage(db, now, (u) => u.sessions(req))

/** Registers the real handlers on a fake host and returns them by method name. */
export async function handlers(options: unknown, version?: string) {
  let got: Record<string, (input: never) => unknown> = {}
  const ctx = {
    app: version ? { version } : undefined,
    options,
    model: { list: async () => [] },
    integration: { connection: {} },
    rpc: {
      register: async (_def: unknown, h: typeof got) => {
        got = h
        return { dispose() {} }
      },
    },
  } as unknown as ServerContext
  await registerUsage(ctx)
  return got
}
