import type { ServerSource, ServerView } from "../fleet/source.ts"
import type { UsageRpc } from "../wire/contract.ts"

/**
 * The part of the host's `ServerRef` the fleet reads. `client` is read on every call: a reconnect
 * replaces it. `Rpc` is the handle the host's client returns for a definition.
 */
type HostServer<Def, Rpc> = Pick<ServerView, "id" | "name" | "local" | "compatible"> & {
  client: { rpc: (def: Def) => Rpc }
}

type HostServers<Def, Rpc> = {
  list(): ReadonlyArray<string>
  get(id: string): (HostServer<Def, Rpc> & { connected: boolean }) | undefined
}

/**
 * Adapts the host's `ctx.servers` to what the fleet needs; `def` is the RPC definition to call. The
 * caller names `Rpc` (the host types its client loosely): the wire schemas in `wire/contract.ts` are
 * what the server answers, so that type argument is the one trust point.
 */
export function fromHost<Def, Rpc extends UsageRpc>(
  servers: HostServers<Def, Rpc>,
  def: Def,
): ServerSource {
  return {
    list: () => servers.list(),
    get(id) {
      const ref = servers.get(id)
      if (!ref) {
        return undefined
      }
      return {
        id: ref.id,
        name: ref.name,
        local: ref.local,
        compatible: ref.compatible,
        rpc: ref.client.rpc(def),
      }
    },
  }
}

/** Changes when a server is listed, unlisted, connects or disconnects: a trigger to reload. */
export function serversKey<Def, Rpc>(servers: HostServers<Def, Rpc>): string {
  return servers
    .list()
    .map((id) => `${id}:${servers.get(id)?.connected ? 1 : 0}`)
    .join(",")
}
