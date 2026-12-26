import { describe, expect, test } from "bun:test"
import { CACHE_RULE, judgeSession } from "../src/model/cache-rule.ts"
import type { Item, Judgment, Notice, Turn } from "../src/model/cache-rule.ts"
import { MINUTE } from "../src/shared/time.ts"

const START = Date.parse("2026-12-20T10:00:00Z")

/** A request with a 20,000-token prompt: 18,000 of it re-sent after a 2,000-token cache read. */
const turn = (over: Partial<Turn> = {}): Turn => ({
  start: START,
  model: "anthropic/opus",
  variant: "",
  finish: "stop",
  input: 1000,
  cacheRead: 2000,
  cacheWrite: 17_000,
  ...over,
})

/** Judges a list of items in order; `child` marks a subagent session. */
function judge(items: Array<Item>, child = false): Array<Judgment> {
  return judgeSession(items, child)
}

const t = (seq: number, turnOver: Partial<Turn> = {}): Item => ({
  kind: "turn",
  seq,
  turn: turn(turnOver),
})
const n = (seq: number, notice: Notice): Item => ({ kind: "notice", seq, notice })

/** Two requests whose second one misses, with the given items between them. */
function missWith(between: Array<Item>, second: Partial<Turn> = {}, child = false) {
  const [, judgment] = judge(
    [t(1), ...between, t(10, { start: START + 60 * 1000, ...second })],
    child,
  )
  return judgment
}

describe("cache-miss rule", () => {
  // covers: cache.rule-first-request
  test("does not judge a session's first request, but still gives it a trigger", () => {
    const [first] = judge([t(1)])
    expect(first).toEqual({
      seq: 1,
      prompt: 20_000,
      resent: 0,
      miss: false,
      reason: null,
      trigger: "first-request",
    })
  })

  // covers: cache.rule-miss-thresholds
  test("a re-sent share of at least half with both token floors is a miss", () => {
    const judgment = missWith([])
    expect(judgment?.miss).toBe(true)
    expect(judgment?.resent).toBe(18_000)
  })

  // covers: cache.rule-miss-thresholds
  test("a comparable prompt below 10,000 tokens is never a miss", () => {
    const judgment = judge([
      t(1, { input: 1000, cacheRead: 0, cacheWrite: 7000 }),
      t(2, { input: 1000, cacheRead: 0, cacheWrite: 7000, start: START + 60 * 1000 }),
    ])[1]
    expect(judgment?.miss).toBe(false)
    expect(judgment?.reason).toBeNull()
  })

  // covers: cache.rule-miss-thresholds
  test("re-sent tokens below 10,000 are not a miss even with a large prompt", () => {
    const judgment = missWith([], { cacheRead: 15_000, input: 0, cacheWrite: 5000 })
    expect(judgment?.resent).toBe(5000)
    expect(judgment?.miss).toBe(false)
  })

  // covers: cache.rule-miss-thresholds
  test("re-sent under half the comparable prompt is not a miss", () => {
    // A 30,000-token prompt, 12,000 of it re-sent: 40%, above the floor but under half.
    const [, judgment] = judge([
      t(1, { input: 0, cacheRead: 0, cacheWrite: 30_000 }),
      t(2, { input: 0, cacheRead: 18_000, cacheWrite: 12_000, start: START + 1000 }),
    ])
    expect(judgment?.resent).toBe(12_000)
    expect(judgment?.miss).toBe(false)
  })

  // covers: cache.rule-resent
  test("re-sent tokens use the smaller of the two prompts and never go below zero", () => {
    const judgment = missWith([], { cacheRead: 50_000, input: 0, cacheWrite: 0 })
    expect(judgment?.resent).toBe(0)
    expect(judgment?.miss).toBe(false)
  })

  // covers: cache.rule-reason-prompt-changed
  test("a compaction between two requests changes the prompt", () => {
    const judgment = missWith([n(5, "compaction")])
    expect(judgment?.reason).toBe("prompt-changed")
    expect(judgment?.trigger).toBe("compaction")
  })

  // covers: cache.rule-reason-prompt-changed
  test("a new model or variant changes the prompt", () => {
    const variant = missWith([], { variant: "high" })
    expect(variant?.reason).toBe("prompt-changed")
    expect(variant?.trigger).toBe("model-change")
    const model = missWith([], { model: "openai/luna" })
    expect(model?.reason).toBe("prompt-changed")
    expect(model?.trigger).toBe("model-change")
  })

  // covers: cache.rule-reason-prompt-changed
  test("a model switch notice changes the prompt even when the model key is the same", () => {
    const judgment = missWith([n(5, "model")])
    expect(judgment?.reason).toBe("prompt-changed")
    expect(judgment?.trigger).toBe("model-change")
  })

  // covers: cache.rule-reason-idle
  test("a gap over five minutes between request starts is idle", () => {
    const judgment = missWith([], { start: START + CACHE_RULE.idleGapMs + 1 })
    expect(judgment?.reason).toBe("idle")
  })

  // covers: cache.rule-reason-idle
  test("a gap of exactly five minutes is not idle", () => {
    const judgment = missWith([], { start: START + CACHE_RULE.idleGapMs })
    expect(judgment?.miss).toBe(true)
    expect(judgment?.reason).toBe("unexplained")
  })

  // covers: cache.rule-reason-prompt-changed
  test("an instruction notice changes the prompt when the gap is short", () => {
    const judgment = missWith([n(5, "instructions")])
    expect(judgment?.reason).toBe("prompt-changed")
    expect(judgment?.trigger).toBe("instructions-changed")
  })

  // covers: cache.rule-reason-order
  test("the first matching reason wins: a compaction during an idle gap is prompt-changed", () => {
    const judgment = missWith([n(5, "compaction")], { start: START + 30 * MINUTE })
    expect(judgment?.reason).toBe("prompt-changed")
  })

  // covers: cache.rule-reason-unexplained
  test("a miss with no explaining event is unexplained", () => {
    const judgment = missWith([])
    expect(judgment?.reason).toBe("unexplained")
    expect(judgment?.trigger).toBe("other")
  })

  // covers: cache.rule-trigger-order
  test("a trigger takes the first match in the spec's order", () => {
    const judgment = missWith([n(5, "user"), n(6, "subagent"), n(7, "compaction")])
    expect(judgment?.trigger).toBe("compaction")
    expect(missWith([n(5, "background"), n(6, "subagent")])?.trigger).toBe("subagent-finished")
    expect(missWith([n(5, "user"), n(6, "background")])?.trigger).toBe("background-finished")
  })

  // covers: cache.rule-trigger-user
  test("a user message gives a user trigger, and a message in a subagent session is told apart", () => {
    expect(missWith([n(5, "user")])?.trigger).toBe("user-message")
    expect(missWith([n(5, "user")], {}, true)?.trigger).toBe("message-to-subagent")
  })

  // covers: cache.rule-trigger-tool-loop
  test("a request after a tool-call finish is a tool loop", () => {
    const judgment = judge([t(1, { finish: "tool-calls" }), t(10, { start: START + 1000 })])[1]
    expect(judgment?.trigger).toBe("tool-loop")
    expect(judgment?.miss).toBe(true)
  })

  // covers: cache.rule-reason-idle
  test("the idle gap is measured from the previous request's start to this request's start", () => {
    const judgment = judge([
      t(1, { start: START }),
      t(2, { start: START + 1 * MINUTE }),
      t(3, { start: START + 7 * MINUTE }),
    ])
    expect(judgment[1]?.reason).toBe("unexplained")
    expect(judgment[2]?.reason).toBe("idle")
  })

  // covers: cache.rule-events-between
  test("only notices between the two requests explain the second one", () => {
    const judgment = judge([
      t(1),
      n(2, "compaction"),
      t(3, { start: START + 1000 }),
      t(4, { start: START + 2000, cacheRead: 2000, cacheWrite: 17_000 }),
    ])
    expect(judgment[1]?.reason).toBe("prompt-changed")
    expect(judgment[2]?.reason).toBe("unexplained")
  })

  // covers: cache.rule-trigger-order
  test("a request with no prompt tokens is not compared, so it cannot hide the next miss", () => {
    const empty = { input: 0, cacheRead: 0, cacheWrite: 0 }
    const judgment = judge([
      t(1, { start: START }),
      t(2, { start: START + MINUTE, ...empty }),
      t(3, { start: START + 2 * MINUTE, input: 1000, cacheRead: 0, cacheWrite: 20_000 }),
    ])
    expect(judgment[1]).toMatchObject({ miss: false, trigger: "no-prompt" })
    expect(judgment[2]).toMatchObject({ miss: true, reason: "unexplained", resent: 20_000 })
  })
})
