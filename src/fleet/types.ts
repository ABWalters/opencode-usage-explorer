import type { Capacity } from "../wire/capacity.ts"
import type { UsageRpc } from "../wire/contract.ts"
import type { Totals } from "../wire/totals.ts"

/** One machine in the selector: a server that answered, or one that did not. */
export type Machine = {
  /** `ServerRef.id` of the server that answers for it; also the selector's value. */
  server: string
  /** The machine's hostname once it answered, else the server's display name. */
  name: string
  online: boolean
  /** Why an offline machine is offline. */
  reason?: string
}

/** The RPC methods that take the request as the caller sends it, from the machine it names. */
type Forwarded = "sessions" | "session" | "sessionDay" | "toolCalls" | "toolCallList"

/**
 * The single data seam the GUI reads through. The panel shows one machine at a time, so every
 * data request names the server (`Machine.server`) it goes to; each returns only what is on screen.
 */
export type UsageApi = {
  /** The server shown until the user picks another: the local one. Undefined when none is listed. */
  defaultServer: () => string | undefined
  /** Every machine the host lists, local first, duplicates (same database) dropped, offline ones kept. */
  machines: () => Promise<Machine[]>
  /** Pre-bucketed usage for the Totals view of one machine, in the given IANA time zone. */
  totals: (server: string, tz: string) => Promise<Totals>
  /**
   * Claude and Codex plan limits. They belong to the accounts, not a machine: the local server
   * answers, and others fill in what it cannot (not signed in there).
   */
  capacity: (force?: boolean) => Promise<Capacity>
} & {
  /** The same call as the RPC method (sessions, session, sessionDay, toolCalls, toolCallList). */
  [K in Forwarded]: (server: string, req: Parameters<UsageRpc[K]>[0]) => ReturnType<UsageRpc[K]>
}
