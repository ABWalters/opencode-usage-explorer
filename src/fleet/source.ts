import type { CallsRequest, ToolCallsRequest } from "../tool-types.ts"
import type {
  CapacityRequest,
  SessionDayRequest,
  SessionRequest,
  SessionsRequest,
} from "../types.ts"

/** What the fleet needs from a server: the RPC methods, reachable through `get(id)` at call time. */
export type UsageRpc = {
  info: (input: Record<string, never>) => Promise<unknown>
  totals: (input: { tz: string; now?: number }) => Promise<unknown>
  capacity: (input: CapacityRequest) => Promise<unknown>
  sessions: (input: SessionsRequest) => Promise<unknown>
  session: (input: SessionRequest) => Promise<unknown>
  sessionDay: (input: SessionDayRequest) => Promise<unknown>
  toolCalls: (input: ToolCallsRequest) => Promise<unknown>
  toolCallList: (input: CallsRequest) => Promise<unknown>
}

export type ServerView = {
  id: string
  name: string
  /** Loopback to the app's own server: preferred when two servers read the same database. */
  local: boolean
  /** False after a health check found the server's version incompatible. */
  compatible: boolean
  rpc: UsageRpc
}

/** The list of servers the host shows (`ctx.servers`). Read `get` on every call: a ref follows reconnects. */
export type ServerSource = {
  list: () => readonly string[]
  get: (id: string) => ServerView | undefined
}
