import { registerUsage } from "./src/server/rpc.ts"
import type { ServerContext } from "./src/server/rpc.ts"

export default {
  id: "token-usage",
  async setup(ctx: ServerContext) {
    const registration = await registerUsage(ctx)
    return async () => {
      await registration.dispose()
    }
  },
}
