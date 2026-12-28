import { describe, expect, test } from "bun:test"
import { commandShapeOf } from "../src/model/command-shape.ts"
import { toolTimeOf } from "../src/model/tool-time.ts"
import { toolTimeText } from "../src/standalone/tool-time-text.ts"

describe("command shape: program and subcommand only", () => {
  test("a plain program and a known subcommand are shown", () => {
    expect(commandShapeOf("git push")).toBe("git push")
    expect(commandShapeOf("gh api repos/owner/name --jq .")).toBe("gh api")
    expect(commandShapeOf("kubectl get secret my-secret -o yaml")).toBe("kubectl get")
    expect(commandShapeOf("npm run deploy-to-prod")).toBe("npm run")
    expect(commandShapeOf("ls")).toBe("ls")
  })

  test("an unknown or flagged subcommand is not shown; the program alone is", () => {
    expect(commandShapeOf("git -C /srv/private push")).toBe("git")
    expect(commandShapeOf("git my-private-branch-name")).toBe("git")
    expect(commandShapeOf("gh auth token")).toBe("gh auth")
  })

  test("arguments, URLs and values never appear", () => {
    const shape = commandShapeOf("git push https://user:pass_LEAK@host.test/repo.git")
    expect(shape).toBe("git push")
    expect(commandShapeOf("curl https://host.test/?key=LEAK")).toBe("curl")
    expect(commandShapeOf("python3 /tmp/work/x.py secret=LEAK")).toBe("python3")
  })

  test("compound and substituted commands are not shown", () => {
    expect(commandShapeOf("cd /home/x/SECRET_PATH && git push")).toBeNull()
    expect(commandShapeOf("git status; rm -rf /srv/LEAK")).toBeNull()
    expect(commandShapeOf("echo $(cat /etc/LEAK)")).toBeNull()
    expect(commandShapeOf("echo hi | nc LEAK.test 9")).toBeNull()
    expect(commandShapeOf("echo `cat LEAK`")).toBeNull()
  })

  test("wrappers are not shown, so the command they run cannot leak", () => {
    expect(commandShapeOf("env TOKEN_LEAK=abc git push")).toBeNull()
    expect(commandShapeOf("sudo rm -rf /etc")).toBeNull()
    expect(commandShapeOf("bash -c curl LEAK")).toBeNull()
    expect(commandShapeOf("npx some-tool LEAK")).toBeNull()
  })

  test("env assignments, paths, script names and key-like words are not shown", () => {
    expect(commandShapeOf("API_KEY_LEAK=abc git push")).toBeNull()
    expect(commandShapeOf("./deploy.sh --token LEAK")).toBeNull()
    expect(commandShapeOf("/usr/local/bin/tool run")).toBeNull()
    expect(commandShapeOf("deploy.sh")).toBeNull()
    expect(commandShapeOf("UPPER_CASE_PROGRAM run")).toBeNull()
    expect(commandShapeOf("abc1234567 run")).toBeNull()
    expect(commandShapeOf("supersecretprogramnamehereLEAK")).toBeNull()
  })

  test("an empty label has no shape", () => {
    expect(commandShapeOf("")).toBeNull()
    expect(commandShapeOf("   ")).toBeNull()
  })
})

/** A finished shell call in session s1. */
const shell = (label: string, ms: number, at: number) => ({
  session: "s1",
  tool: "shell",
  label,
  at,
  ms,
  status: "ok" as const,
})

describe("tool time: commands are shown by shape, never by text", () => {
  // covers: drivers.cli-tool-time
  test("slowest and repeated shell calls show the shape; leaking labels never reach the text", () => {
    const time = toolTimeOf(
      [
        shell("cd /home/x/SECRET_PATH && git push", 9000, 1),
        shell("git push https://tok_LEAK@host.test", 5000, 2),
        shell("git push https://tok_LEAK@host.test", 4000, 3),
        shell("API_KEY_LEAK=abc git status", 3000, 4),
      ],
      { slowest: 10, repeated: 10, hash: (label) => `h${label.length}` },
    )
    const pushed = time.repeated.find((row) => row.command === "git push")
    expect(pushed?.calls).toBe(2)
    expect(time.slowest.map((call) => call.command)).toEqual([null, "git push", "git push", null])

    const text = toolTimeText(time, "UTC", 10)
    expect(text).toContain("git push")
    expect(text).not.toContain("LEAK")
    expect(text).not.toContain("SECRET_PATH")
    expect(text).not.toContain("host.test")
    expect(text).not.toContain("/home/x")
  })
})
