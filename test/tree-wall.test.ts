import { describe, expect, test } from "bun:test"
import { lengthOf, questionSpans, toolSpans, wallSplit, workSpans } from "../src/model/tree-wall.ts"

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
