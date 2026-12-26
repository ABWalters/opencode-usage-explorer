import { readFileSync } from "node:fs"
import { resolveConfig } from "../server/options.ts"
import { openSource } from "../server/db/store/sync.ts"
import { readAgentTotals, readDriverSessions } from "../server/db/readers/drivers.ts"
import { PriceFile } from "../model/drivers-report/prices.ts"
import type { Prices } from "../model/drivers-report/prices.ts"
import { buildDriversReport } from "../model/drivers-report/report.ts"
import { compareAgents } from "../model/drivers-report/agents.ts"
import { databaseOption } from "./database-option.ts"
import { resolvePeriod, UsageArgumentError } from "./period.ts"
import { definedOnly, scan, text, wholeNumber } from "./store-args.ts"
import { textDrivers } from "./drivers-text.ts"

const DRIVERS_SCHEMA_VERSION = 1
const DEFAULT_ROWS = 15
const FLAGS: ReadonlySet<string> = new Set([
  "--agent",
  "--roots",
  "--exclude-directory",
  "--prices",
  "--split",
  "--last",
  "--this-week",
  "--from",
  "--to",
  "--tz",
  "--database",
  "--json",
  "--limit",
])

function parseDriversArgs(args: Array<string>) {
  const flags = scan(args, FLAGS)
  const splitText = text(flags, "--split")
  const split = splitText === undefined ? undefined : Date.parse(splitText)
  if (Number.isNaN(split)) {
    throw new UsageArgumentError("--split needs a date and time, for example 2026-01-31T18:00.")
  }
  return {
    split,
    roots: flags.has("--roots"),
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
  const prices = readPrices(parsed.prices)
  const config = resolveConfig({ database: databaseOption(parsed.database) })
  const db = openSource(config.path)
  const range = { from: period.from, to: period.to }
  let sessions: ReturnType<typeof readDriverSessions>
  let agents: ReturnType<typeof readAgentTotals>
  try {
    db.run("BEGIN")
    sessions = readDriverSessions(db, range, {
      agent: parsed.agent,
      roots: parsed.roots,
      excludeDirectory: parsed.excludeDirectory,
    })
    agents = readAgentTotals(db, range)
    db.run("COMMIT")
  } finally {
    db.close()
  }
  const reportFor = (from: number, to: number) =>
    buildDriversReport(sessions, { from, to, agent: parsed.agent, prices })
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
    agents: compareAgents(agents, prices),
    ...reportFor(range.from, range.to),
    split:
      parsed.split === undefined
        ? null
        : {
            at: new Date(parsed.split).toISOString(),
            before: reportFor(range.from, Math.min(range.to, parsed.split - 1)),
            after: reportFor(Math.max(range.from, parsed.split), range.to),
          },
  }
  return {
    stdout: parsed.json ? `${JSON.stringify(view)}\n` : textDrivers(view, parsed.limit),
    exitCode: 0,
  }
}

export type DriversView = ReturnType<typeof buildDriversReport> & {
  period: { from: string; to: string; timeZone: string }
  scope: { agent: string | null; roots: boolean; excludedDirectory: string | null }
  agents: ReturnType<typeof compareAgents>
  split: {
    at: string
    before: ReturnType<typeof buildDriversReport>
    after: ReturnType<typeof buildDriversReport>
  } | null
}
