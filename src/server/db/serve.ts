import type { Database } from "bun:sqlite"
import { parentPort } from "node:worker_threads"
import { toWire } from "./errors.ts"
import type { WireError } from "./errors.ts"
import { openReadonly } from "./open.ts"
import { assertSupported } from "./probe.ts"

/** A named read: runs against an open, supported database and returns a cloneable value. */
export type Reader = (db: Database, input: never) => unknown

export type Request = { id: number; name: string; path: string; input: unknown }
export type Response = { id: number; value?: unknown; error?: WireError }

/**
 * The Worker side. Keeps one read-only handle per database path, checks the schema when it opens
 * it, and answers each request with a value or an error; a failure never leaves a request
 * unanswered. A database that fails the check is not kept, so it is checked again next call.
 */
export function serve(readers: Record<string, Reader>, port = parentPort) {
  const open = new Map<string, Database>()
  const dbFor = (path: string): Database => {
    const kept = open.get(path)
    if (kept) {
      return kept
    }
    const db = openReadonly(path)
    try {
      assertSupported(db)
    } catch (error) {
      db.close()
      throw error
    }
    open.set(path, db)
    return db
  }
  const answer = async (req: Request): Promise<Response> => {
    try {
      const read = readers[req.name]
      if (!read) {
        throw new Error(`Unknown reader ${req.name}`)
      }
      return { id: req.id, value: await read(dbFor(req.path), req.input as never) }
    } catch (error) {
      return { id: req.id, error: toWire(error) }
    }
  }
  port?.on("message", (req: Request) => {
    void answer(req).then((res) => port?.postMessage(res))
  })
}
