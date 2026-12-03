import { createHash } from "node:crypto"
import { realpathSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/** The database's real path, so a symlink to it yields the same key; unresolved if missing. */
export function resolvedPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/**
 * Where the rollup for one source database lives: `$OPENCODE_USAGE_ROLLUP`, else a cache file named
 * after the source's real path, under the XDG cache directory.
 */
export function defaultRollupPath(
  sourcePath: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (env.OPENCODE_USAGE_ROLLUP) return env.OPENCODE_USAGE_ROLLUP
  const hash = createHash("sha1").update(resolvedPath(sourcePath)).digest("hex").slice(0, 10)
  const cache = env.XDG_CACHE_HOME || join(homedir(), ".cache")
  return join(cache, "opencode", "token-usage", `rollup-${hash}.db`)
}
