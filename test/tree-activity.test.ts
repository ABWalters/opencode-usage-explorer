import { describe, expect, test } from "bun:test"
import { HOUR } from "../src/shared/time.ts"
import { activityOf } from "../src/standalone/tree-activity.ts"
import type { SessionToolCall } from "../src/server/db/readers/tool-time.ts"
import type { MemberWork } from "../src/server/db/store/session-query.ts"

/** The period: hours 10 to 20 of a synthetic day, so nothing depends on the real clock. */
const window = { from: 10 * HOUR, to: 20 * HOUR }

const request = (
  started: number,
  ended: number,
  opts: { tokens?: number; finish?: string } = {},
): MemberWork => ({
  session_id: "tree",
  started,
  ended,
  agent: "build",
  provider: "anthropic",
  model: "synthetic",
  tokens: opts.tokens ?? 100,
  prompt: opts.tokens ?? 100,
  cost: 0,
  usable: 1,
  finish: opts.finish ?? "tool-calls",
})

const call = (at: number, ms: number, status = "ok", tool = "shell"): SessionToolCall => ({
  session: "tree",
  u: 0,
  tool,
  label: "",
  at,
  ms,
  chars: 0,
  status: status as SessionToolCall["status"],
})

describe("a tree's activity inside its period", () => {
  test("work before or after the period is clipped, and the start and end follow the clip", () => {
    const activity = activityOf([request(8 * HOUR, 12 * HOUR)], [], [], window)
    expect(activity.busyMs).toBe(2 * HOUR)
    expect(activity.startedAt).toBe(10 * HOUR)
    expect(activity.endedAt).toBe(12 * HOUR)
  })

  test("a tool run that runs past the period counts only the part inside it", () => {
    const activity = activityOf([], [], [call(19 * HOUR, 3 * HOUR)], window)
    expect(activity.toolRunMs).toBe(1 * HOUR)
    expect(activity.busyMs).toBe(1 * HOUR)
  })

  test("a request with no tokens that runs for hours is stale and counts nothing", () => {
    const activity = activityOf(
      [
        request(11 * HOUR, 53 * HOUR, { tokens: 0, finish: "error" }),
        request(15 * HOUR, 16 * HOUR),
      ],
      [],
      [],
      window,
    )
    expect(activity.busyMs).toBe(1 * HOUR)
    expect(activity.startedAt).toBe(15 * HOUR)
  })

  test("an errored request with tokens that runs for hours is stale too", () => {
    const activity = activityOf(
      [request(12 * HOUR, 32 * HOUR, { finish: "error" })],
      [],
      [],
      window,
    )
    expect(activity.busyMs).toBe(0)
    expect(activity.startedAt).toBe(0)
  })

  test("a long request that finished its tool calls cleanly stays busy", () => {
    const activity = activityOf([request(11 * HOUR, 14 * HOUR)], [], [], window)
    expect(activity.busyMs).toBe(3 * HOUR)
  })

  test("a long call that failed is stale, but a long call that finished ok is a real wait", () => {
    const stale = activityOf([], [], [call(11 * HOUR, 5 * HOUR, "error")], window)
    expect(stale.toolRunMs).toBe(0)
    const sleep = activityOf([], [], [call(11 * HOUR, 5 * HOUR, "ok")], window)
    expect(sleep.toolRunMs).toBe(5 * HOUR)
  })
})
