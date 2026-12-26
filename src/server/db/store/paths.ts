import { createHash } from "node:crypto"
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, rmSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, extname, join } from "node:path"
import { resolvedPath } from "../open.ts"

/** `$XDG_CACHE_HOME/usage-explorer/`, or `~/.cache/usage-explorer/`. */
export function storeDir(env: Record<string, string | undefined> = process.env): string {
  return join(env.XDG_CACHE_HOME || join(homedir(), ".cache"), "usage-explorer")
}

/** One store file per source database: the database's name and a hash of its real path. */
export function storePathFor(sourcePath: string, dir: string): string {
  const hash = createHash("sha256").update(resolvedPath(sourcePath)).digest("hex").slice(0, 12)
  const stem = basename(sourcePath, extname(sourcePath)).replaceAll(/[^a-zA-Z0-9._-]/g, "-")
  return join(dir, `${stem}-${hash}.sqlite`)
}

/** Creates the folder and the store file readable only by the user, before SQLite opens it. */
export function prepareStoreFile(path: string) {
  const dir = dirname(path)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  if (!existsSync(path)) {
    closeSync(openSync(path, "a", 0o600))
  }
  chmodSync(path, 0o600)
}

/** Removes the store file and its WAL and shared-memory files, so the next open starts empty. */
export function removeStoreFiles(path: string) {
  for (const suffix of ["", "-wal", "-shm"]) {
    rmSync(`${path}${suffix}`, { force: true })
  }
}
