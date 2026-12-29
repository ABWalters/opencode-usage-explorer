import { rowTokens } from "../../src/model/rows.ts"
import { breakdownOf } from "../../src/model/tools/breakdown.ts"
import { buildCalls } from "../../src/model/tools/build.ts"
import type { WallSpend } from "../../src/model/tools/build.ts"
import { pageOf } from "../../src/model/tools/rank.ts"
import { SHELL_TOOLS, SUBAGENT } from "../../src/model/tools/types.ts"
import type { Call } from "../../src/wire/tools.ts"
import type {
  CallsPage,
  CallsRequest,
  ToolBreakdown,
  ToolCallsRequest,
} from "../../src/wire/tools.ts"
import type { ToolCallRow } from "../../src/model/tools/types.ts"
import type { Fixture, StoredSession } from "../fixtures/model.ts"
import { seededRandom } from "../fixtures/prng.ts"

const SHELL = [
  "git status --short",
  "pnpm test",
  "cd /repo && rg -n usage src",
  "for f in *.md; do wc -l $f; done",
  "cat README.md",
  "sed -n 1,80p src/a.ts",
  "pnpm check",
  "git log --oneline -20",
  "ls -la src/app",
]
const PATHS = [
  "src/gui/panel.tsx",
  "src/server/usage.ts",
  "src/model/tools/redact.ts",
  "test/fleet-requests.test.ts",
  "package.json",
  "docs/guide/setup.md",
  "preview/fake/server.ts",
  "README.md",
]
const PATTERNS = ["TODO", "export function", String.raw`rpc\.register`, "toolCalls", "units"]
const URLS = ["https://docs.example.dev/api", "https://github.com/acme/repo/issues/42"]
const SUBS = ["explore", "general", "worker"]

/** A stable seed from the session id, so the same session always gives the same calls. */
const seedOf = (id: string) => id.split("").reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)

/** One row per tool call the session's counts claim, spread over its span, oldest first. */
function callsOf(s: StoredSession): Array<ToolCallRow> {
  if (!s.rows.length) {
    return []
  }
  const r = seededRandom(seedOf(s.id))
  const { rng, int, pick, weighted } = r
  const start = Math.min(...s.rows.map((x) => x.t))
  const end = Math.max(...s.rows.map((x) => x.e))
  const span = Math.max(1, end - start)
  const children = s.units.map((_, i) => i).filter((i) => i >= 1)
  const rows: Array<ToolCallRow> = []

  for (const [tool, count] of Object.entries(s.tools)) {
    for (let i = 0; i < count; i++) {
      const at = start + Math.floor(rng() * span)
      const u = children.length && rng() < 0.2 ? pick(children) : 0
      const row: ToolCallRow = {
        u,
        tool,
        label: "",
        at,
        ms: int(20, 900),
        chars: int(200, 20_000),
        status: "ok",
      }
      if (tool === SUBAGENT) {
        row.label = pick(["Map usage tables", "Check SQL indexes", "Summarise findings"])
        row.sub = pick(SUBS)
        if (children.length) {
          row.child = s.units[pick(children)]?.id ?? s.id
        }
        row.ms = int(20_000, 400_000)
      } else if (SHELL_TOOLS.has(tool)) {
        row.label = pick(SHELL)
        const speed = weighted<"fast" | "slow" | "stuck">([
          ["fast", 85],
          ["slow", 12],
          ["stuck", 3],
        ])
        if (speed === "fast") {
          row.ms = int(20, 3000)
        } else if (speed === "slow") {
          row.ms = int(3000, 20_000)
        } else {
          row.ms = 120_000
          row.status = "timeout"
        }
        if (row.status === "ok" && rng() < 0.06) {
          row.status = "error"
          row.exit = 1
        }
      } else if (tool === "read" || tool === "edit" || tool === "write") {
        row.label = pick(PATHS)
        row.ms = int(1, 40)
      } else if (tool === "grep" || tool === "glob") {
        row.label = pick(PATTERNS)
      } else if (tool === "webfetch") {
        row.label = pick(URLS)
        row.ms = int(300, 6000)
      } else {
        row.label = "update"
      }
      if (row.status === "ok" && rng() < 0.03) {
        row.status = "error"
      }
      rows.push(row)
    }
  }
  return rows.sort((a, b) => a.at - b.at)
}

/** The same usage the server reads per session: tokens, cost and wall time from its rows. */
function usageOf(s: StoredSession): Map<string, WallSpend> {
  const usage = new Map<string, WallSpend>()
  s.rows.forEach((r) => {
    const id = s.units[r.u]?.id
    if (!id) {
      return
    }
    const u = usage.get(id) ?? { tokens: 0, cost: 0, wall: 0 }
    u.tokens += rowTokens(r)
    u.cost += r.cost
    u.wall = Math.max(u.wall, r.e - (s.units[r.u]?.created ?? 0))
    usage.set(id, u)
  })
  return usage
}

/** The calls of one root session, built the way the server builds them. */
function callsFor(fx: Fixture, id: string): Array<Call> {
  const s = fx.sessions.find((x) => x.id === id)
  if (!s) {
    throw new Error(`Unknown session ${id}`)
  }
  const data = { id: s.id, units: s.units.map((u) => u.id), calls: callsOf(s) }
  const units = s.units.map((u) => ({ agent: u.agent, depth: u.depth, provider: "" }))
  return buildCalls(data, units, usageOf(s))
}

/** The ToolBreakdown call: the tool calls of one root session, as the server sends them. */
export function toolCallsOf(fx: Fixture, req: ToolCallsRequest): ToolBreakdown {
  return breakdownOf(req.id, callsFor(fx, req.id))
}

/** One page of the ranked calls, as the server sends them. */
export function toolCallListOf(fx: Fixture, req: CallsRequest): CallsPage {
  return pageOf(callsFor(fx, req.id), req)
}
