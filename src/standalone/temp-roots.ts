import { tmpdir } from "node:os"
import { isUnderTempRoot } from "../model/context-report.ts"

/**
 * System temp roots. Sessions run there are eval and scratch runs, not the user's work. `context`
 * and `drivers` both leave them out unless `--include-temp` is given, so they count the same sessions.
 */
const TEMP_ROOTS = ["/tmp", "/var/tmp", tmpdir()]

/** Windows paths are compared without regard to case. */
const CASE_INSENSITIVE = process.platform === "win32"

/** Whether a session's directory is one of the temp roots or lies under one. */
export const inTempRoot = (directory: string) =>
  isUnderTempRoot(directory, TEMP_ROOTS, CASE_INSENSITIVE)
