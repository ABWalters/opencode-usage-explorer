import type { UsageRpc } from "../wire/contract.ts"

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
  list: () => ReadonlyArray<string>
  get: (id: string) => ServerView | undefined
}
