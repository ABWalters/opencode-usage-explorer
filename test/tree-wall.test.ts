import { describe, expect, test } from "bun:test"
import { lengthOf, toolSpans, wallSplit, workSpans } from "../src/model/tree-wall.ts"

describe("wall time: spans of a session tree", () => {
  // covers: session.wall-split
  test("busy, tool, model, waiting and idle time split the wall time without overlap", () => {
    const split = wallSplit({
      work: [
        { start: 0, end: 10 },
        { start: 5, end: 20 },
      ],
      tools: [{ start: 2, end: 4 }],
      waits: [{ start: 18, end: 30 }],
      start: 0,
      end: 40,
    })
    expect(split).toEqual({
      wallMs: 40,
      busyMs: 20,
      toolMs: 2,
      modelMs: 18,
      waitingUserMs: 10,
      idleMs: 10,
    })
  })

  test("a wait inside busy time is not counted twice, and overlapping calls count once", () => {
    expect(
      lengthOf([
        { start: 0, end: 10 },
        { start: 5, end: 12 },
      ]),
    ).toBe(12)
    // Model time is the busy time that no tool call covers: 10 minus the two 1s calls.
    const split = wallSplit({
      work: [{ start: 0, end: 10 }],
      tools: [
        { start: 3, end: 4 },
        { start: 6, end: 7 },
      ],
      waits: [],
      start: 0,
      end: 10,
    })
    expect(split.modelMs).toBe(8)
  })

  test("questions are waits, not work; subagent calls cover their child but are not tool time", () => {
    const tools = [
      { tool: "question", at: 0, ms: 100 },
      { tool: "subagent", at: 10, ms: 50 },
      { tool: "shell", at: 70, ms: null },
    ]
    expect(workSpans([], [], tools)).toEqual([{ start: 10, end: 60 }])
    expect(toolSpans(tools)).toEqual([])
  })
})
