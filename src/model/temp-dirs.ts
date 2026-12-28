import { tmpdir } from "node:os"
import { isUnderTempRoot } from "./context-report.ts"

/**
 * System temp roots. A session run in one of them is an eval or scratch run, not the user's work.
 * Every CLI report that counts sessions leaves them out unless `--include-temp` is given, and the
 * store records the flag when it loads each session, so the reports agree.
 */
const TEMP_ROOTS = ["/tmp", "/var/tmp", tmpdir()]

/** Windows paths are compared without regard to case. */
const CASE_INSENSITIVE = process.platform === "win32"

/** Whether a session's directory is one of the temp roots or lies under one. */
export const isTempDirectory = (directory: string) =>
  isUnderTempRoot(directory, TEMP_ROOTS, CASE_INSENSITIVE)
