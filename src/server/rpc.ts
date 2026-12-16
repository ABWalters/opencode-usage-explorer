import { TokenUsageRPC } from "../contract.ts"
import { type ConnectionApi, createCapacity } from "./capacity/read.ts"
import { createUsage } from "./usage.ts"

/** The host context the server part is handed: its model list, logins and RPC registry. */
export type ServerContext = {
  app?: { version: string }
  model: { list(): Promise<unknown> }
  integration: { connection: ConnectionApi }
  rpc: {
    register(
      def: typeof TokenUsageRPC,
      handlers: Record<string, (input: never) => unknown>,
    ): Promise<{ dispose(): Promise<void> | void }>
  }
}

/** Thin adapter: maps each RPC method onto `createUsage`. A new method is one line here. */
export async function registerUsage(ctx: ServerContext) {
  const usage = createUsage({
    listModels: () => ctx.model.list(),
    openCodeVersion: ctx.app?.version,
  })
  const capacity = createCapacity({ connection: ctx.integration.connection })
  const registration = await ctx.rpc.register(TokenUsageRPC, {
    info: usage.info,
    totals: usage.totals,
    sessions: usage.sessions,
    session: usage.session,
    sessionDay: usage.sessionDay,
    toolCalls: usage.toolCalls,
    toolCallList: usage.toolCallList,
    capacity: capacity.read,
  })
  return {
    dispose: async () => {
      usage.close()
      await registration.dispose()
    },
  }
}
