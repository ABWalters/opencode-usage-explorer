import { isAbsolute, resolve } from "node:path"

/** A `--database` value as the config expects it: `~` and absolute paths as given, others from the working directory. */
export function databaseOption(path: string | undefined) {
  if (!path) {
    return undefined
  }
  if (path === "~" || path.startsWith("~/") || isAbsolute(path)) {
    return path
  }
  return resolve(path)
}
