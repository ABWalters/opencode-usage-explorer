import { resolveConfig } from "../server/options.ts"
import { databaseOption } from "./database-option.ts"
import { DbError } from "../server/db/errors.ts"
import { createUsage } from "../server/usage.ts"
import { UsageArgumentError, resolvePeriod } from "./period.ts"
import { startStandaloneServer } from "./server.ts"
import { executeCache } from "./cache-command.ts"
import { executeSync } from "./sync-command.ts"
import { StoreError } from "../server/db/store/sync.ts"
import { formatRecordedUsd } from "./usd.ts"
import type { ReportGroupBy } from "../server/report.ts"

const HELP = `Usage Explorer

  usage-explorer usage [--by model|agent] [period] [options]
    --last 7d                 rolling interval ending now (default: 7d; 1d–30d)
    --this-week               local calendar week beginning Monday
    --from YYYY-MM-DD         inclusive local start date
    --to YYYY-MM-DD           inclusive local end date (use with --from)
    --tz IANA_ZONE            time zone for date boundaries and labels
    --database PATH           OpenCode database (relative paths use the current directory)
    --json                    write the versioned JSON report to stdout
    --api-pricing             opt in to a separate API-price estimate
  usage-explorer cache [--by model|agent|session|trigger] [period] [options]
    --last 7d                 rolling days ending now (default: 7d; any length)
    --this-week, --from/--to  as for usage; --all covers the whole store
    --limit N                 rows to print (default: 50)
    --no-sync                 read the store as it is, without refreshing it
    --tz, --database, --json  as for usage
  usage-explorer sync [--check|--rebuild] [--database PATH]
  usage-explorer serve [--port PORT] [--database PATH] [--api-pricing]
  usage-explorer --help`

type UsageArgs = {
  groupBy: ReportGroupBy
  last?: string
  thisWeek: boolean
  from?: string
  to?: string
  tz?: string
  database?: string
  json: boolean
  apiPricing: boolean
}

/** The help flags, which both option parsers answer before anything else. */
const isHelp = (arg: string) => arg === "--help" || arg === "-h"

/**
 * Walks the option words in order. `visit` gets each option and `take`, which reads the value
 * after it and skips that word. Empty words are skipped; a repeated option throws.
 */
function eachOption(
  args: Array<string>,
  visit: (arg: string, take: (flag: string) => string) => void,
) {
  const seen = new Set<string>()
  let next = 0
  while (next < args.length) {
    const arg = args[next]
    next++
    if (!arg) {
      continue
    }
    if (seen.has(arg)) {
      throw new UsageArgumentError(`Option ${arg} may be used only once.`)
    }
    seen.add(arg)
    visit(arg, (flag) => {
      const value = needValue(args, next - 1, flag)
      next++
      return value
    })
  }
}

function needValue(args: Array<string>, index: number, flag: string): string {
  const value = args[index + 1]
  if (!value || value.startsWith("--")) {
    throw new UsageArgumentError(`${flag} needs a value.`)
  }
  return value
}

export function parseUsageArgs(args: Array<string>): UsageArgs {
  const result: UsageArgs = {
    groupBy: "model",
    thisWeek: false,
    json: false,
    apiPricing: false,
  }
  eachOption(args, (arg, take) => {
    if (isHelp(arg)) {
      throw new UsageArgumentError("help")
    }
    switch (arg) {
      case "--by": {
        const value = take(arg)
        if (value !== "model" && value !== "agent") {
          throw new UsageArgumentError("--by must be model or agent.")
        }
        result.groupBy = value
        break
      }
      case "--last":
        result.last = take(arg)
        break
      case "--this-week":
        result.thisWeek = true
        break
      case "--from":
        result.from = take(arg)
        break
      case "--to":
        result.to = take(arg)
        break
      case "--tz":
        result.tz = take(arg)
        break
      case "--database":
        result.database = take(arg)
        break
      case "--json":
        result.json = true
        break
      case "--api-pricing":
        result.apiPricing = true
        break
      default:
        throw new UsageArgumentError(`Unknown option "${arg}".`)
    }
  })
  const periodCount =
    Number(result.last !== undefined) +
    Number(result.thisWeek) +
    Number(result.from !== undefined || result.to !== undefined)
  if (periodCount > 1 || (result.from === undefined) !== (result.to === undefined)) {
    throw new UsageArgumentError(
      "Choose one period: --last <1d..30d>, --this-week, or both --from and --to.",
    )
  }
  return result
}

function parseServeArgs(args: Array<string>) {
  let port = 4178
  let database: string | undefined
  let apiPricing = false
  try {
    eachOption(args, (arg, take) => {
      if (isHelp(arg)) {
        throw new UsageArgumentError("help")
      }
      if (arg === "--api-pricing") {
        apiPricing = true
      } else if (arg === "--port") {
        const value = take(arg)
        if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65_535) {
          throw new UsageArgumentError("--port must be a whole number from 1 through 65535.")
        }
        port = Number(value)
      } else if (arg === "--database") {
        database = take(arg)
      } else {
        throw new UsageArgumentError(`Unknown serve option "${arg}".`)
      }
    })
  } catch (error) {
    if (error instanceof UsageArgumentError && error.message === "help") {
      return { help: true as const }
    }
    throw error
  }
  return { port, database: databaseOption(database), apiPricing }
}

export function textReport(report: {
  groupBy: ReportGroupBy
  period: { from: string; to: string; timeZone: string; kind: string }
  totals: { tokens: number; recordedUsd: number }
  groups: Array<{ key: string; name: string; tokens: number; recordedUsd: number }>
  apiPricing?: {
    status: "available" | "unavailable"
    estimateUsd?: number
    coverage: { priced: number; unpriced: number; unknownRoute: number }
  }
}) {
  const lines = [
    `Usage by ${report.groupBy} · ${report.period.from} – ${report.period.to} · ${report.period.timeZone}`,
    `Tokens: ${report.totals.tokens.toLocaleString()} · Recorded USD: ${formatRecordedUsd(report.totals.recordedUsd)}`,
    "",
    `${report.groupBy === "model" ? "Model" : "Agent"}\tTokens\tRecorded USD`,
    ...report.groups.map(
      (row) => `${row.name}\t${row.tokens.toLocaleString()}\t${formatRecordedUsd(row.recordedUsd)}`,
    ),
  ]
  if (report.apiPricing) {
    lines.push(
      "",
      report.apiPricing.status === "available"
        ? `API-price estimate: ${formatRecordedUsd(report.apiPricing.estimateUsd ?? 0)}`
        : "API-price estimate: unavailable",
      `Coverage: ${report.apiPricing.coverage.priced} priced · ${report.apiPricing.coverage.unpriced} unpriced · ${report.apiPricing.coverage.unknownRoute} unknown route`,
    )
  }
  return `${lines.join("\n")}\n`
}

export async function executeUsage(
  args: Array<string>,
  now = Date.now(),
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseUsageArgs(args)
  const period = resolvePeriod(
    {
      last: parsed.last,
      thisWeek: parsed.thisWeek,
      from: parsed.from,
      to: parsed.to,
      tz: parsed.tz,
    },
    now,
  )
  const config = resolveConfig({
    ...(databaseOption(parsed.database) ? { database: databaseOption(parsed.database) } : {}),
    fillApiPricing: parsed.apiPricing,
  })
  const usage = createUsage({ ...config, listModels: async () => [] })
  try {
    const result = await usage.report({
      from: period.from,
      to: period.to,
      groupBy: parsed.groupBy,
    })
    const apiPricing = parsed.apiPricing
      ? await usage.apiPricing({
          scope: "range",
          window: { from: period.from, to: period.to },
        })
      : undefined
    const report = {
      schemaVersion: 1,
      groupBy: parsed.groupBy,
      period: {
        from: period.fromDate,
        to: period.toDate,
        timeZone: period.timeZone,
        kind: period.kind,
      },
      ...result,
      ...(apiPricing
        ? {
            apiPricing: {
              status: apiPricing.priced > 0 ? ("available" as const) : ("unavailable" as const),
              ...(apiPricing.priced > 0 ? { estimateUsd: apiPricing.cost } : {}),
              coverage: {
                priced: apiPricing.priced,
                unpriced: apiPricing.unpriced,
                unknownRoute: apiPricing.unknownRoute,
              },
            },
          }
        : {}),
    }
    return {
      stdout: parsed.json ? `${JSON.stringify(report)}\n` : textReport(report),
      exitCode: 0,
    }
  } finally {
    usage.close()
  }
}

export function usageFailureMessage(error: unknown): string {
  if (error instanceof UsageArgumentError) {
    return error.message
  }
  if (error instanceof DbError) {
    if (error.code === "query" || error.code === "worker-crashed") {
      return "Could not read OpenCode usage."
    }
    return error.message
  }
  return "Could not read OpenCode usage."
}

/** Store commands: a data failure is exit 1; the message says what the user can do. */
function storeFailureMessage(error: unknown): string {
  if (error instanceof UsageArgumentError || error instanceof StoreError) {
    return error.message
  }
  if (error instanceof DbError) {
    return usageFailureMessage(error)
  }
  return "Could not read or update the usage store."
}

export async function runCli(
  args: Array<string> = process.argv.slice(2),
  output = {
    stdout: (text: string) => process.stdout.write(text),
    stderr: (text: string) => process.stderr.write(text),
  },
) {
  const [command, ...rest] = args
  if (command === undefined || command === "--help" || command === "-h") {
    output.stdout(`${HELP}\n`)
    return 0
  }
  if (command === "usage") {
    try {
      if (rest.includes("--help") || rest.includes("-h")) {
        output.stdout(`${HELP}\n`)
        return 0
      }
      const report = await executeUsage(rest)
      output.stdout(report.stdout)
      return report.exitCode
    } catch (error) {
      if (error instanceof UsageArgumentError && error.message === "help") {
        output.stdout(`${HELP}\n`)
        return 0
      }
      const exitCode = error instanceof UsageArgumentError ? 2 : 1
      output.stderr(`${usageFailureMessage(error)}\n`)
      return exitCode
    }
  }
  if (command === "serve") {
    try {
      const parsed = parseServeArgs(rest)
      if ("help" in parsed) {
        output.stdout(`${HELP}\n`)
        return 0
      }
      const server = await startStandaloneServer(parsed)
      output.stdout(`Usage Explorer is running at ${server.url}\n`)
      const stop = () => {
        void server.close()
      }
      process.once("SIGINT", stop)
      process.once("SIGTERM", stop)
      return 0
    } catch (error) {
      const exitCode = error instanceof UsageArgumentError ? 2 : 1
      output.stderr(
        `${error instanceof Error ? error.message : "Could not start Usage Explorer."}\n`,
      )
      return exitCode
    }
  }
  if (command === "cache" || command === "sync") {
    try {
      if (rest.includes("--help") || rest.includes("-h")) {
        output.stdout(`${HELP}\n`)
        return 0
      }
      const report = command === "cache" ? await executeCache(rest) : await executeSync(rest)
      output.stdout(report.stdout)
      return report.exitCode
    } catch (error) {
      output.stderr(`${storeFailureMessage(error)}\n`)
      return error instanceof UsageArgumentError ? 2 : 1
    }
  }
  output.stderr(`Unknown command "${command}".\n`)
  return 2
}
