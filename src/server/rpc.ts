import { TokenUsageRPC } from "../wire/contract.ts"
import type { UsageHandlers } from "../wire/contract.ts"
import { createCapacity } from "./capacity/read.ts"
import type { ConnectionApi } from "./capacity/read.ts"
import { resolveConfig } from "./options.ts"
import type { Config } from "./options.ts"
import { createUsage } from "./usage.ts"

/** The host context the server part is handed: its model list, logins and RPC registry. */
export type ServerContext = {
  app?: { version: string; channel?: string }
  /** The plugin's `options` from the OpenCode config; checked once at startup. */
  options?: unknown
  model: { list(): Promise<unknown> }
  integration: { connection: ConnectionApi }
  rpc: {
    register(
      def: typeof TokenUsageRPC,
      handlers: UsageHandlers,
    ): Promise<{ dispose(): Promise<void> | void }>
  }
}

/** Thin adapter: maps each RPC method onto `createUsage`. A new method is one line here. */
export async function registerUsage(ctx: ServerContext) {
  // Bad options do not crash the server: each data read answers the one `invalid-config` error.
  let config: Config = {
    path: "",
    fillApiPricing: false,
  }
  let configError: Error | undefined
  try {
    config = resolveConfig(ctx.options, { channel: ctx.app?.channel })
  } catch (error) {
    configError = error instanceof Error ? error : new Error(String(error))
  }
  const usage = createUsage({
    ...config,
    configError,
    listModels: () => ctx.model.list(),
    openCodeVersion: ctx.app?.version,
  })
  const capacity = createCapacity({ connection: ctx.integration.connection })
  const registration = await ctx.rpc.register(TokenUsageRPC, {
    info: usage.info,
    apiPricing: usage.apiPricing,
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
