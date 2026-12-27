import { isRecord } from "../../../shared/record.ts"

/**
 * Reads of loosely typed message JSON. A missing or wrong-typed field reads as empty, zero or no
 * rows, so a message from another OpenCode version is counted rather than thrown.
 */
export const text = (value: unknown) => (typeof value === "string" ? value : "")
export const count = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0)
export const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})
export const list = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? value.filter(isRecord) : []
