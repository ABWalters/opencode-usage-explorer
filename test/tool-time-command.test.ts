import { describe, expect, test } from "bun:test"
import { toolTimeOf } from "../src/model/tool-time.ts"
import { toolTimeText } from "../src/standalone/tool-time-text.ts"

/** A finished call in session s1. Labels are what the reader hands over: already masked. */
const call = (tool: string, label: string, ms: number, at: number) => ({
  session: "s1",
  tool,
  label,
  at,
  ms,
  status: "ok" as const,
})

const options = { slowest: 10, repeated: 10, hash: (label: string) => `h${label.length}` }

describe("tool time: a shell command is shown in full, masked", () => {
  // covers: drivers.cli-tool-time
  test("slowest and repeated shell calls show the whole masked command", () => {
    const time = toolTimeOf(
      [
        call("shell", "git push origin feature/x", 9000, 1),
        call("shell", "pnpm test --filter api", 5000, 2),
        call("shell", "pnpm test --filter api", 4000, 3),
      ],
      options,
    )
    expect(time.slowest.map((row) => row.command)).toEqual([
      "git push origin feature/x",
      "pnpm test --filter api",
      "pnpm test --filter api",
    ])
    expect(time.repeated).toEqual([
      {
        tool: "shell",
        hash: "h22",
        command: "pnpm test --filter api",
        calls: 2,
        totalMs: 9000,
      },
    ])
    const text = toolTimeText(time, "UTC", 10)
    expect(text).toContain("git push origin feature/x")
    expect(text).toContain("pnpm test --filter api")
  })

  test("a masked secret stays masked, and a line break shows as an escape on one row", () => {
    const time = toolTimeOf(
      [call("shell", "curl -H 'Authorization: ***'\necho done", 2000, 1)],
      options,
    )
    expect(time.slowest[0]?.command).toBe("curl -H 'Authorization: ***'\necho done")
    const row = toolTimeText(time, "UTC", 10)
      .split("\n")
      .find((line) => line.includes("curl"))
    expect(row).toContain(String.raw`curl -H 'Authorization: ***'\necho done`)
  })

  test("a call that is not a shell call has no command; an empty shell label has none either", () => {
    const time = toolTimeOf(
      [call("edit", "src/app.ts", 1000, 1), call("shell", "", 500, 2)],
      options,
    )
    expect(time.slowest.map((row) => row.command)).toEqual([null, null])
    expect(time.repeated).toEqual([])
  })
})
