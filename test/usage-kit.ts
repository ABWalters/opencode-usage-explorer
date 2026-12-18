import type { Database } from "bun:sqlite"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { registerUsage } from "../src/server/rpc.ts"
import type { ServerContext } from "../src/server/rpc.ts"
import { createUsage } from "../src/server/usage.ts"
import type { SessionRequest } from "../src/wire/session.ts"
import type { SessionsRequest } from "../src/wire/sessions.ts"
import type { TotalsRequest } from "../src/wire/totals.ts"
import { withTempDir } from "./tmp-kit.ts"

/**
 * The readers as the RPC exposes them, on an in-memory fixture: it is written to a temporary file
 * (the Worker opens files), and the file is removed afterwards.
 */
async function withUsage<T>(
  db: Database,
  now: number,
  run: (usage: ReturnType<typeof createUsage>) => Promise<T>,
) {
  const { dir, cleanup } = withTempDir("token-usage-kit-")
  const path = join(dir, "opencode.db")
  writeFileSync(path, db.serialize())
  const usage = createUsage({ path, now: () => now, listModels: async () => [] })
  try {
    return await run(usage)
  } finally {
    usage.close()
    cleanup()
  }
}

export const totalsAt = (db: Database, req: TotalsRequest) => withUsage(db, 0, (u) => u.totals(req))

export const sessionsAt = (db: Database, now: number, req: SessionsRequest) =>
  withUsage(db, now, (u) => u.sessions(req))

/** One root session's full summary, slices included, as the RPC answers it. */
export const sessionAt = (db: Database, now: number, req: SessionRequest) =>
  withUsage(db, now, (u) => u.session(req))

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
