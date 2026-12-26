import type { Notice } from "../cache-rule.ts"
import type { Entry, Request } from "./types.ts"

/** The label of the turn this message starts, or undefined when it does not wake the model. */
export function wakeOf(entry: Entry): string | undefined {
  if (entry.type === "user") {
    return entry.source === "" ? "user" : `user: ${entry.source}`
  }
  if (entry.type === "synthetic") {
    return entry.source === "" ? "notice" : `notice: ${entry.source}`
  }
  return undefined
}

/** The same message as the cache-miss rule names it. */
export function noticeOf(entry: Entry): Notice {
  switch (entry.type) {
    case "compaction":
      return "compaction"
    case "model-switched":
      return "model"
    case "system":
      return "instructions"
    case "user":
      return "user"
    default:
      return entry.source === "subagent" ? "subagent" : "background"
  }
}

const CLASSES: Array<[string, RegExp]> = [
  ["delegate", /^subagent/],
  ["edit files", /^(edit|write|patch)/],
  ["read and search", /^(read|grep|glob)/],
  ["shell", /^shell/],
  ["code mode", /^execute/],
]

/** What a request did, from its tool calls: the first class any of them matches. */
export function classOf(request: Request): string {
  if (request.tools.length === 0) {
    return "reply only"
  }
  const hit = CLASSES.find(([, pattern]) => request.tools.some((t) => pattern.test(t.name)))
  return hit?.[0] ?? "other tools"
}
