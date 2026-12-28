import { readFileSync } from "node:fs"
import { resolveConfig } from "../server/options.ts"
import { openSource } from "../server/db/store/sync.ts"
import { readAgentTotals, readDriverSessions } from "../server/db/readers/drivers.ts"
import { PriceFile } from "../model/drivers-report/prices.ts"
import type { Prices } from "../model/drivers-report/prices.ts"
import { buildDriversReport } from "../model/drivers-report/report.ts"
import { compareAgents } from "../model/drivers-report/agents.ts"
import { readSessionToolCalls } from "../server/db/readers/tool-time.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"
import { toolTimeOf } from "../model/tool-time.ts"
import { commandHasher, loadCommandKey } from "./command-key.ts"
import { isTempDirectory } from "../model/temp-dirs.ts"
import { toolTimeText } from "./tool-time-text.ts"
import { databaseOption } from "./database-option.ts"
import { resolvePeriod, UsageArgumentError } from "./period.ts"
import { definedOnly, scan, text, wholeNumber } from "./store-args.ts"
import { textDrivers, textDriversCompare } from "./drivers-text.ts"
import { compareBlock } from "../model/compare.ts"
import { parseVs, resolveComparison } from "./compare-period.ts"
import { compareView } from "./compare-view.ts"
import { driversNotes, driversSpecs, withoutUsd } from "./drivers-compare.ts"
import type { DriversSide } from "./drivers-compare.ts"

const DRIVERS_SCHEMA_VERSION = 1
const DEFAULT_ROWS = 15
const ANY_RANGE = Number.POSITIVE_INFINITY
const FLAGS: ReadonlySet<string> = new Set([
  "--agent",
  "--roots",
  "--exclude-directory",
  "--prices",
  "--include-temp",
  "--split",
  "--tool-time",
  "--last",
  "--this-week",
  "--from",
  "--to",
  "--tz",
  "--database",
  "--json",
  "--limit",
  "--vs",
])

function parseDriversArgs(args: Array<string>) {
  const flags = scan(args, FLAGS)
  const splitText = text(flags, "--split")
  const split = splitText === undefined ? undefined : Date.parse(splitText)
  if (Number.isNaN(split)) {
    throw new UsageArgumentError("--split needs a date and time, for example 2026-01-31T18:00.")
  }
  const vs = parseVs(text(flags, "--vs"))
  const toolTime = flags.has("--tool-time")
  if (toolTime && (vs !== undefined || split !== undefined)) {
    throw new UsageArgumentError(
      "--tool-time covers one period, so it cannot be combined with --vs or --split.",
    )
  }
  return {
    split,
    vs,
    toolTime,
    roots: flags.has("--roots"),
    includeTemp: flags.has("--include-temp"),
    thisWeek: flags.has("--this-week"),
    json: flags.has("--json"),
    limit: wholeNumber(text(flags, "--limit")) ?? DEFAULT_ROWS,
    ...definedOnly({
      agent: text(flags, "--agent"),
      excludeDirectory: text(flags, "--exclude-directory"),
      prices: text(flags, "--prices"),
      last: text(flags, "--last"),
      from: text(flags, "--from"),
      to: text(flags, "--to"),
      tz: text(flags, "--tz"),
      database: text(flags, "--database"),
    }),
  }
}

function readPrices(path: string | undefined): Prices {
  if (path === undefined) {
    return {}
  }
  try {
    return PriceFile.parse(JSON.parse(readFileSync(path, "utf8")))
  } catch {
    throw new UsageArgumentError(
      `${path} is not a price file. It maps "provider/model" to input, cacheRead, cacheWrite and output, in USD per million tokens.`,
    )
  }
}

/**
 * `drivers` reads OpenCode's database live: tool results and messages are not in the usage store.
 * The sessions, their items and the totals come from one read transaction.
 */
export async function executeDrivers(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseDriversArgs(args)
  const period = resolvePeriod(
    {
      last: parsed.last,
      thisWeek: parsed.thisWeek,
      from: parsed.from,
      to: parsed.to,
      tz: parsed.tz,
    },
    now,
    Number.POSITIVE_INFINITY,
  )
  const comparison =
    parsed.vs === undefined ? undefined : resolveComparison(period, parsed.vs, ANY_RANGE, now)
  const prices = readPrices(parsed.prices)
  // Without a price file every USD figure is unknown, so the text shows a dash, not $0.00.
  const priced = Object.keys(prices).length > 0
  const config = resolveConfig({ database: databaseOption(parsed.database) })
  const db = openSource(config.path)
  const range = { from: period.from, to: period.to }
  const scope = {
    agent: parsed.agent,
    roots: parsed.roots,
    excludeDirectory: parsed.excludeDirectory,
  }
  // Both periods are read in one transaction, so a concurrent write cannot split the figures.
  // Sessions in system temp directories are left out unless --include-temp, as `context` does.
  const readSide = (from: number, to: number): DriversRead => {
    const found = readDriverSessions(db, { from, to }, scope)
    const sessions = parsed.includeTemp
      ? found
      : found.filter((session) => !isTempDirectory(session.directory ?? ""))
    return {
      sessions,
      excludedTemp: found.length - sessions.length,
      agents: readAgentTotals(db, { from, to }),
    }
  }
  let sideA: DriversRead
  let sideB: DriversRead | undefined
  let calls: Array<SessionToolCall> = []
  try {
    db.run("BEGIN")
    sideA = readSide(range.from, range.to)
    sideB = comparison === undefined ? undefined : readSide(comparison.b.from, comparison.b.to)
    if (parsed.toolTime) {
      calls = readSessionToolCalls(
        db,
        sideA.sessions.map((session) => session.id),
        range,
      )
    }
    db.run("COMMIT")
  } finally {
    db.close()
  }
  // Tool time keeps the `--agent` scope: a call counts when its message's agent is that agent.
  // An unfinished call has no run time; the model is told so, not given the reader's 0.
  const scoped = calls
    .filter((call) => parsed.agent === undefined || call.agent === parsed.agent)
    .map((call) => ({
      ...call,
      ms: call.unfinished ? null : call.ms,
      status: call.unfinished ? ("unfinished" as const) : call.status,
    }))
  const toolTime = parsed.toolTime
    ? toolTimeOf(scoped, {
        slowest: parsed.limit,
        repeated: parsed.limit,
        hash: commandHasher(loadCommandKey(env)),
      })
    : undefined
  const reportFor = (side: DriversRead, from: number, to: number) =>
    buildDriversReport(side.sessions, { from, to, agent: parsed.agent, prices })
  const reportA = reportFor(sideA, range.from, range.to)
  const agentsA = compareAgents(sideA.agents, prices)
  const view = {
    schemaVersion: DRIVERS_SCHEMA_VERSION,
    kind: "drivers",
    period: {
      from: period.fromDate,
      to: period.toDate,
      timeZone: period.timeZone,
      kind: period.kind,
    },
    scope: {
      agent: parsed.agent ?? null,
      roots: parsed.roots,
      excludedDirectory: parsed.excludeDirectory ?? null,
    },
    agents: agentsA,
    ...reportA,
    split:
      parsed.split === undefined
        ? null
        : {
            at: new Date(parsed.split).toISOString(),
            before: reportFor(sideA, range.from, Math.min(range.to, parsed.split - 1)),
            after: reportFor(sideA, Math.max(range.from, parsed.split), range.to),
          },
    // Sessions in temp directories left out, and counted here so the report says so.
    excluded: { temporaryDirectory: sideA.excludedTemp },
    // Added only with --tool-time: run time of the tool calls in the period, from the live source.
    ...(toolTime === undefined ? {} : { toolTime }),
  }
  // Compare output is added only with --vs. It sets period A's report beside period B's sections.
  const sideAView: DriversSide = { report: reportA, agents: agentsA }
  const sideBView: DriversSide | undefined =
    comparison === undefined || sideB === undefined
      ? undefined
      : {
          report: reportFor(sideB, comparison.b.from, comparison.b.to),
          agents: compareAgents(sideB.agents, prices),
        }
  if (comparison !== undefined && sideBView !== undefined) {
    const compare = compareView(
      comparison,
      priced ? driversSpecs : withoutUsd(driversSpecs),
      sideAView,
      sideBView,
    )
    const notes = driversNotes(sideAView, sideBView)
    if (parsed.json) {
      const out = { ...view, compare: compareBlock(compare.head, compare.sections, notes) }
      return { stdout: `${JSON.stringify(out)}\n`, exitCode: 0 }
    }
    return {
      stdout: textDriversCompare(view, compare, notes, parsed.limit, priced),
      exitCode: 0,
    }
  }
  if (parsed.json) {
    return { stdout: `${JSON.stringify(view)}\n`, exitCode: 0 }
  }
  const toolText =
    toolTime === undefined ? "" : toolTimeText(toolTime, period.timeZone, parsed.limit)
  return { stdout: `${textDrivers(view, parsed.limit, priced)}${toolText}`, exitCode: 0 }
}

/** What one period reads from the database: its sessions and agent totals. */
type DriversRead = {
  sessions: ReturnType<typeof readDriverSessions>
  /** Sessions left out as system temp directories. */
  excludedTemp: number
  agents: ReturnType<typeof readAgentTotals>
}

export type DriversView = ReturnType<typeof buildDriversReport> & {
  period: { from: string; to: string; timeZone: string }
  scope: { agent: string | null; roots: boolean; excludedDirectory: string | null }
  excluded: { temporaryDirectory: number }
  agents: ReturnType<typeof compareAgents>
  split: {
    at: string
    before: ReturnType<typeof buildDriversReport>
    after: ReturnType<typeof buildDriversReport>
  } | null
}
