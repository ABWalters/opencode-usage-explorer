import type { ServerSource, ServerView, UsageRpc } from "../fleet/source.ts"

/** The part of the host's `ServerRef` the fleet reads. `client` is read on every call: a reconnect replaces it. */
export type HostServer<Def> = Pick<ServerView, "id" | "name" | "local" | "compatible"> & {
  client: { rpc: (def: Def) => unknown }
}

export type HostServers<Def> = {
  list(): readonly string[]
  get(id: string): (HostServer<Def> & { connected: boolean }) | undefined
}

/** Adapts the host's `ctx.servers` to what the fleet needs; `def` is the RPC definition to call. */
export function fromHost<Def>(servers: HostServers<Def>, def: Def): ServerSource {
  return {
    list: () => servers.list(),
    get(id) {
      const ref = servers.get(id)
      if (!ref) return undefined
      return {
        id: ref.id,
        name: ref.name,
        local: ref.local,
        compatible: ref.compatible,
        // The host types the handle from the definition's schemas, which only say `object`; the
        // wire types in `types.ts` are what the server returns, so the cast is the one trust point.
        rpc: ref.client.rpc(def) as unknown as UsageRpc,
      }
    },
  }
}

/** Changes when a server is listed, unlisted, connects or disconnects: a trigger to reload. */
export function serversKey<Def>(servers: HostServers<Def>): string {
  return servers
    .list()
    .map((id) => `${id}:${servers.get(id)?.connected ? 1 : 0}`)
    .join(",")
}
