import { describe, expect, test } from "bun:test"
import { waitKindOf } from "../src/model/wait-kind.ts"

describe("shell calls that wait", () => {
  // covers: usage.cli-session-waits
  test("a call that only sleeps, watches or polls is a wait", () => {
    expect(waitKindOf("sleep 30")).toBe("wait")
    expect(waitKindOf("timeout 600 sleep 5")).toBe("wait")
    expect(waitKindOf("gh run watch 12345")).toBe("wait")
    expect(waitKindOf("gh pr checks 7 --watch")).toBe("wait")
    expect(waitKindOf("until gh run view 9 --json status; do sleep 10; done")).toBe("wait")
  })

  // covers: usage.cli-session-waits
  test("a poll loop whose check is piped is mixed: the pipe is work, so it is not counted", () => {
    expect(waitKindOf("until gh run view 9 | grep -q done; do sleep 10; done")).toBe("mixed")
  })

  // covers: usage.cli-session-waits
  test("a call that waits and works is mixed, not a wait", () => {
    expect(waitKindOf("pnpm test && sleep 5")).toBe("mixed")
    expect(waitKindOf("for i in 1 2; do pnpm test; sleep 5; done")).toBe("mixed")
  })

  // covers: usage.cli-session-waits
  test("a lock is mixed: its run time cannot be split into waiting and work", () => {
    expect(waitKindOf("flock /tmp/lock -c 'pnpm build'")).toBe("mixed")
  })

  // covers: usage.cli-session-waits
  test("work, and words that only look like waiting, are not waits", () => {
    expect(waitKindOf("pnpm test")).toBeNull()
    expect(waitKindOf("grep watch src/app.ts")).toBeNull()
    expect(waitKindOf("tsc --watch")).toBeNull()
    expect(waitKindOf("echo sleep")).toBeNull()
    expect(waitKindOf("")).toBeNull()
  })

  // covers: usage.cli-session-waits
  test("redirections with an ampersand do not split a command", () => {
    expect(waitKindOf("pnpm test 2>&1")).toBeNull()
  })
})
