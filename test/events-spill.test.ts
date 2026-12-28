import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { addMessage, addSession, createSourceDb, NOW } from "./cache-fixture.ts"
import { at, json } from "./usage-store-kit.ts"
import { withTempDir } from "./tmp-kit.ts"
import { assistant } from "./session-tree-kit.ts"
import { executeEvents } from "../src/standalone/events-command.ts"
import { SECOND } from "../src/shared/time.ts"

type Row = Record<string, unknown> & { type: string }

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

/** A shell call whose result is a saved output: the header, then the shown tail. Synthetic text. */
const SPILLED = [
  "[output spilled: 18900 bytes, 302 lines, saved to /tmp/x/out.txt; grep -n WARN it]",
  "last line of the install",
].join("\n")

/** A completed shell call whose result text is `text`. */
const call = (text: string, command: string, offset: number) => ({
  type: "tool",
  name: "shell",
  state: {
    status: "completed",
    input: { command },
    content: [{ type: "text", text }],
  },
  time: { created: at(offset), ran: at(offset), completed: at(offset) - SECOND },
})

/** One session with a shell call that spilled, and one with an ordinary result. */
function fixture() {
  const temp = withTempDir("events-spill-")
  const source = join(temp.dir, "opencode.db")
  const env = { XDG_CACHE_HOME: join(temp.dir, "cache") }
  const db = createSourceDb(source)
  addSession(db, "root", { created: at(300), project: "/work/synthetic" })
  assistant(db, "root", 1, {
    start: at(290),
    completed: at(289),
    input: 100,
    output: 10,
    cost: 0.1,
    content: [call(SPILLED, "pnpm install", 290), call("ok\nok", "pnpm test", 280)],
  })
  addMessage(db, "root", 2, "user", at(295), { time: { created: at(295) }, text: "install" })
  db.close()
  cleanups.push(temp.cleanup)
  return { source, env }
}

async function rowsOf(args: Array<string>, env: Record<string, string>) {
  const { stdout, exitCode } = await executeEvents(args, NOW, env)
  expect(exitCode).toBe(0)
  return stdout
    .trimEnd()
    .split("\n")
    .slice(1)
    .map((line) => json<Row>(line))
    .filter((row) => row.type === "tool")
}

describe("events: a tool row says how big its result was and whether it spilled", () => {
  // covers: events.tool-result-size
  test("a saved shell output is marked spilled and carries the size of what the model saw", async () => {
    const { source, env } = fixture()
    const rows = await rowsOf(["--database", source, "--type", "tool"], env)
    const install = rows.find((row) => row.group === "pnpm install")
    const test_ = rows.find((row) => row.group === "pnpm test")
    expect(install).toMatchObject({ spilled: true, resultChars: SPILLED.length })
    expect(test_).toMatchObject({ spilled: false, resultChars: "ok\nok".length })
  })
})
