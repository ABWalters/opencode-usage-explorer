export type DbErrorCode = "unsupported-schema" | "query" | "timeout" | "worker-crashed"

/**
 * A database failure with a code the caller can tell apart. The message is what the GUI shows in
 * its error notice, so each one reads as a sentence.
 */
export class DbError extends Error {
  readonly code: DbErrorCode
  constructor(code: DbErrorCode, message: string) {
    super(message)
    this.name = "DbError"
    this.code = code
  }
}

const CODES: readonly string[] = ["unsupported-schema", "query", "timeout", "worker-crashed"]

/** What crosses the Worker boundary for a failure: an `Error` itself does not survive it. */
export type WireError = { code: string; message: string }

export function toWire(e: unknown): WireError {
  if (e instanceof DbError) return { code: e.code, message: e.message }
  return { code: "query", message: e instanceof Error ? e.message : String(e) }
}

export function fromWire(w: WireError): DbError {
  return new DbError(CODES.includes(w.code) ? (w.code as DbErrorCode) : "query", w.message)
}
