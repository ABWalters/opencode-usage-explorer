import * as z from "zod/mini"
import { str } from "./shared.ts"

/** Which machine a server runs on and which database it reads. */
export const Info = z.object({
  /** `os.hostname()` of the machine that runs the server. */
  host: str,
  /** Hostname plus the real path of the database: two servers with the same key read the same data. */
  dbKey: str,
})
export const InfoRequest = z.object({})
