/** The OpenCode release the plugin was last tested with (see the supported-OpenCode decision). */
const TESTED_OPENCODE = "2.4.2"

type DbErrorCode =
  | "unsupported-schema"
  | "source-damaged"
  | "invalid-config"
  | "database-missing"
  | "window-too-large"
  | "query"
  | "timeout"
  | "worker-crashed"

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

const CODES: ReadonlySet<string> = new Set([
  "unsupported-schema",
  "invalid-config",
  "database-missing",
  "window-too-large",
  "query",
  "timeout",
  "worker-crashed",
])

/** The one message for a database file that is not there; see `docs/configuration.md`. */
export function missingDatabase(path: string): DbError {
  return new DbError(
    "database-missing",
    `No OpenCode database at ${path}. Set the \`database\` option or start OpenCode once.`,
  )
}

/** What crosses the Worker boundary for a failure: an `Error` itself does not survive it. */
export type WireError = { code: string; message: string }

export function toWire(e: unknown): WireError {
  if (e instanceof DbError) {
    return { code: e.code, message: e.message }
  }
  return { code: "query", message: e instanceof Error ? e.message : String(e) }
}

export function fromWire(w: WireError): DbError {
  return new DbError(CODES.has(w.code) ? (w.code as DbErrorCode) : "query", w.message)
}

/**
 * An `unsupported-schema` error with the tested and running OpenCode versions added; any other
 * error unchanged. The Worker cannot know the running version, so the main thread adds it.
 */
export function withVersions(e: unknown, running?: string): unknown {
  if (!(e instanceof DbError) || e.code !== "unsupported-schema") {
    return e
  }
  const now = running ? `; running ${running}` : ""
  return new DbError(e.code, `${e.message} (Tested with OpenCode ${TESTED_OPENCODE}${now}.)`)
}
