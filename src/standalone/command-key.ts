import { createHmac, randomBytes } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { storeDir } from "../server/db/store/paths.ts"

/** The key file's name, kept in the store folder beside the store. */
const KEY_FILE = "tool-hash.key"
const KEY_BYTES = 32
/** Hex characters kept from each HMAC: enough to tell commands apart in one report. */
const HASH_LENGTH = 12

/**
 * The local random key that keys command hashes. It is created on first use, in the store folder,
 * readable only by the user (0600). Without it a hash cannot be matched to a command someone
 * guesses, so a shared report does not reveal the commands it counts. The key never leaves the
 * machine and is never printed.
 */
export function loadCommandKey(env: Record<string, string | undefined> = process.env): Buffer {
  const dir = storeDir(env)
  const path = join(dir, KEY_FILE)
  if (existsSync(path)) {
    chmodSync(path, 0o600)
    return readFileSync(path)
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const key = randomBytes(KEY_BYTES)
  try {
    writeFileSync(path, key, { mode: 0o600, flag: "wx" })
  } catch (error) {
    // Another run created the key between the check and the write: use that key.
    if (error instanceof Error && "code" in error && error.code === "EEXIST") {
      return readFileSync(path)
    }
    throw error
  }
  return key
}

/** A function from a command label to its short keyed hash (HMAC-SHA256, hex, cut). */
export function commandHasher(key: Buffer): (label: string) => string {
  return (label) => createHmac("sha256", key).update(label).digest("hex").slice(0, HASH_LENGTH)
}
