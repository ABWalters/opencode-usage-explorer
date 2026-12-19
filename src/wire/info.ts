import * as z from "zod/mini"
import { str } from "./shared.ts"

/**
 * The version of this RPC contract. A server and a client with different versions do not talk:
 * the fleet shows the machine as "Update Usage Explorer on this machine". Bump it on any change
 * that a client could misread.
 */
export const CONTRACT_VERSION = 6

/** Which machine a server runs on, which database it reads and which contract it speaks. */
export const Info = z.object({
  /** `os.hostname()` of the machine that runs the server. */
  host: str,
  /** Hostname plus the real path of the database: two servers with the same key read the same data. */
  dbKey: str,
  /** `CONTRACT_VERSION` of the server. */
  contractVersion: z.int(),
  /** Whether subscription cost estimates are enabled on this server. */
  fillApiPricing: z.boolean(),
})
export const InfoRequest = z.object({})

// Payload types, derived from the schemas above.
export type Info = z.infer<typeof Info>
