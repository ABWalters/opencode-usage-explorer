import { describe, expect, test } from "bun:test"
import {
  isStaleCall,
  isStaleRequest,
  lengthOf,
  questionSpans,
  toolSpans,
  wallSplit,
  workSpans,
} from "../src/model/tree-wall.ts"

const HOUR_MS = 60 * 60 * 1000

describe("wall time: spans of a session tree", () => {
  // covers: session.wall-split
  test("busy, tool, model, waiting and idle time add up to the wall time", () => {
    const split = wallSplit({
      work: [
        { start: 0, end: 10 },
        { start: 5, end: 20 },
      ],
      tools: [{ start: 2, end: 4 }],
      waits: [{ start: 22, end: 30 }],
    })
    expect(split).toEqual({
      startedAt: 0,
      endedAt: 30,
      wallMs: 30,
      busyMs: 20,
      toolBusyMs: 2,
      modelMs: 18,
      waitingUserMs: 8,
      waitingMs: 0,
      mixedWaitMs: 0,
      idleMs: 2,
    })
    expect(split.busyMs + split.waitingUserMs + split.idleMs).toBe(split.wallMs)
  })

  test("a question with no later user turn is a wait, cut out of the request that held it", () => {
    const tools = [{ tool: "question", at: 20, ms: 30 }]
    const work = workSpans([{ at: 0, ended: 100 }], [], tools)
    expect(work).toEqual([
      { start: 0, end: 20 },
      { start: 50, end: 100 },
    ])
    const split = wallSplit({ work, tools: toolSpans(tools), waits: questionSpans(tools) })
    expect(split).toEqual({
      startedAt: 0,
      endedAt: 100,
      wallMs: 100,
      busyMs: 70,
      toolBusyMs: 0,
      modelMs: 70,
      waitingUserMs: 30,
      waitingMs: 0,
      mixedWaitMs: 0,
      idleMs: 0,
    })
  })

  test("the window runs to the last wait, so a wait after the last work is not clipped", () => {
    const split = wallSplit({
      work: [{ start: 0, end: 10 }],
      tools: [],
      waits: [{ start: 20, end: 30 }],
    })
    expect(split.wallMs).toBe(30)
    expect(split.waitingUserMs).toBe(10)
    expect(split.idleMs).toBe(10)
  })

  test("overlapping spans count once, and tool time is the busy time a tool call covers", () => {
    expect(
      lengthOf([
        { start: 0, end: 10 },
        { start: 5, end: 12 },
      ]),
    ).toBe(12)
    const split = wallSplit({
      work: [{ start: 0, end: 10 }],
      tools: [
        { start: 3, end: 4 },
        { start: 6, end: 7 },
      ],
      waits: [],
    })
    expect(split.toolBusyMs).toBe(2)
    expect(split.modelMs).toBe(8)
  })

  test("subagent calls cover their child but are not tool time; unfinished calls cover nothing", () => {
    const tools = [
      { tool: "subagent", at: 10, ms: 50 },
      { tool: "shell", at: 70, ms: null },
    ]
    expect(workSpans([], [], tools)).toEqual([{ start: 10, end: 60 }])
    expect(toolSpans(tools)).toEqual([])
  })
})

describe("stale runs: a run over two hours that never finished is not real time", () => {
  // covers: session.wall-split
  test("a request is stale only when it has no tokens or ended in error", () => {
    expect(isStaleRequest({ ms: 3 * HOUR_MS, tokens: 0, finish: "stop" })).toBe(true)
    expect(isStaleRequest({ ms: 3 * HOUR_MS, tokens: 10, finish: "error" })).toBe(true)
    expect(isStaleRequest({ ms: 3 * HOUR_MS, tokens: 10, finish: "stop" })).toBe(false)
    expect(isStaleRequest({ ms: HOUR_MS, tokens: 0, finish: "error" })).toBe(false)
  })

  // covers: session.wall-split
  test("a long call that reported an exit status is real time, not stale", () => {
    expect(isStaleCall({ ms: 42 * HOUR_MS, status: "error", exit: 1 })).toBe(false)
    expect(isStaleCall({ ms: 42 * HOUR_MS, status: "error" })).toBe(true)
    expect(isStaleCall({ ms: 42 * HOUR_MS, status: "ok" })).toBe(false)
  })
})
