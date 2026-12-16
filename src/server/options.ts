import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import * as z from "zod/mini"
import type { CacheConfig } from "./db/day-cache.ts"
import { DbError } from "./db/errors.ts"

/**
 * The plugin's options, from its entry in the OpenCode config (`ctx.options`). They are checked
 * once, at startup. This file is the only place that knows the defaults and where they come from.
 */
const Path = z.string().check(z.minLength(1))
const Options = z.strictObject({
  /** The OpenCode database to read; the one OpenCode itself uses when not set. */
  database: z.optional(Path),
  /** `false` turns the closed-day cache off; a folder path moves it; otherwise the default folder. */
  cache: z.optional(z.union([z.boolean(), Path])),
})

/** What the rest of the server needs: the database to read and the cache settings. */
export type Config = { path: string; cache: CacheConfig }

/** The host facts the defaults depend on; each defaults to this process. */
type HostFacts = { env?: NodeJS.ProcessEnv; home?: string; channel?: string }

/** Channels whose database is plain `opencode.db`, as in OpenCode itself. */
const SHARED_DB_CHANNELS = ["latest", "dev", "beta", "next", "prod"]

const shape = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "an array" : typeof v)

/** One sentence naming the first bad option and the shape of the value it got. */
function invalid(raw: unknown, error: z.core.$ZodError): DbError {
  const issue = error.issues[0]
  const unknown = issue?.code === "unrecognized_keys" ? String(issue.keys[0]) : undefined
  const name = unknown ?? (issue?.path[0] !== undefined ? String(issue.path[0]) : undefined)
  const got = name && !unknown ? shape((raw as Record<string, unknown>)[name]) : undefined
  const why = unknown
    ? "there is no such option. The options are `database` and `cache`."
    : name === "cache"
      ? `expected true, false or a folder path, got ${got}.`
      : name
        ? `expected a file path (text), got ${got}.`
        : `expected an object of options, got ${shape(raw)}.`
  return new DbError(
    "invalid-config",
    `Invalid Usage Explorer option${name ? ` \`${name}\`` : "s"}: ${why} Fix the plugin entry in your OpenCode config.`,
  )
}

/** `~` is the home folder; a relative path is relative to `base`. */
function place(path: string, home: string, base: string) {
  if (path === "~" || path.startsWith("~/")) return join(home, path.slice(1))
  return isAbsolute(path) ? path : join(base, path)
}

/**
 * Checks the options and fills in the defaults. Throws one `invalid-config` error for the first
 * unknown option or wrong value; it never falls back to a default for a bad value.
 */
export function resolveConfig(raw: unknown, host: HostFacts = {}): Config {
  const parsed = Options.safeParse(raw ?? {})
  if (!parsed.success) throw invalid(raw, parsed.error)
  const { env = process.env, home = homedir(), channel } = host
  const dataDir = join(env.XDG_DATA_HOME || join(home, ".local", "share"), "opencode")
  const cacheHome = env.XDG_CACHE_HOME || join(home, ".cache")
  const cacheDir = join(cacheHome, "opencode", "usage-explorer")

  const shared =
    !channel ||
    SHARED_DB_CHANNELS.includes(channel) ||
    ["1", "true"].includes(env.OPENCODE_DISABLE_CHANNEL_DB ?? "")
  const file = shared ? "opencode.db" : `opencode-${channel.replace(/[^a-zA-Z0-9._-]/g, "-")}.db`
  const path = place(parsed.data.database ?? env.OPENCODE_DB ?? file, home, dataDir)

  const cache = parsed.data.cache
  const folder = typeof cache === "string" ? place(cache, home, cacheHome) : cacheDir
  return { path, cache: { root: folder, enabled: cache !== false } }
}
