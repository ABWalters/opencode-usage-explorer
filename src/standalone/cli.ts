import { databaseOption } from "./database-option.ts"
import { DbError } from "../server/db/errors.ts"
import { UsageArgumentError } from "./period.ts"
import { storeDir } from "../server/db/store/paths.ts"
import { startStandaloneServer } from "./server.ts"
import { executeCache } from "./cache-command.ts"
import { executeSync } from "./sync-command.ts"
import { executeDrivers } from "./drivers-command.ts"
import { executeContext } from "./context-command.ts"
import { executeUsage } from "./usage-command.ts"
import { executeSessions } from "./sessions-command.ts"
import { executeSession } from "./session-command.ts"
import { executeEvents } from "./events-command.ts"
import { StoreError } from "../server/db/store/sync.ts"

const HELP = `Usage Explorer

  usage-explorer usage [--by model|agent|tree|project|day|week|month] [period] [options]
    --last 7d                 rolling days ending now (default: 7d; any length)
    --this-week, --from/--to  as for cache; --all covers the whole history
    --limit N                 text rows to print (default: 50); not with --json
    --no-sync                 read the store as it is, without refreshing it; not with --api-pricing
    --tz IANA_ZONE            time zone for date boundaries and day, week and month groups
    --database PATH           OpenCode database (relative paths use the current directory)
    --json                    write the versioned JSON report to stdout (every group)
    --api-pricing             opt in to a separate API-price estimate, read live
    --price-as PAIRS          with --api-pricing: price a route as another model's list rates, as
                              provider/model=provider/model, comma-separated (an estimate, not an invoice)
    --include-temp            count sessions in system temp directories (left out by default)
    --vs previous|FROM..TO    compare with the same days just before, or with dates FROM..TO
    tree is a session tree: a root and its subagents, named by the root's title; --json keys each
                              tree by its root session ID
  usage-explorer sessions [--sort SORT] [period] [options]
    --sort                    largest first (default: tokens): cost, tokens, resent, start, end
                              (latest first), busy or tool (busy and tool run time, by the period)
    --api-pricing             add an API-price estimate per tree; with --sort cost, rank by it
    --price-as PAIRS          with --api-pricing: as for usage
    --limit N, --no-sync, --tz, --database, --json, --last, --this-week, --from/--to, --all
    --include-temp            count sessions in system temp directories (left out by default)
  usage-explorer session <id> [period] [options]
    the session tree holding <id>; the default period is the whole history and every
    member is listed; --limit keeps the root and <id>
    --timeline                the tree's requests, tool calls, user waits, child results and
                              compactions in time order (no message text or tool input)
    --api-pricing             add the tree's API-price estimate; not with --timeline
    --price-as PAIRS          with --api-pricing: as for usage
    --include-temp            count sessions in system temp directories (left out by default)
  usage-explorer events [period] [options]
    one JSON object per line, after a header line: requests, tool calls, edits, subagent calls,
    compactions, and user and final assistant text, with session tree, depth and agent
    --session ID             only the tree holding this session
    --type LIST              comma-separated: request, tool, edit, subagent, compaction, user, assistant
    --agent NAME             only rows of this agent
    --text                   add commands, inputs, paths, errors and message text, clipped to 300 characters
    --full-text              add them whole (up to 4000 characters); implies --text
    --include-temp           count sessions in system temp directories (left out by default)
    --last 7d, --this-week, --from/--to, --all, --tz, --database, --no-sync
  usage-explorer cache [--by model|agent|session|trigger] [period] [options]
    --last 7d                 rolling days ending now (default: 7d; any length)
    --this-week, --from/--to  as for usage; --all covers the whole store
    --limit N                 rows to print (default: 50)
    --no-sync                 read the store as it is, without refreshing it
    --tz, --database, --json, --include-temp  as for usage
  usage-explorer drivers [--agent NAME] [--roots] [period] [options]
    what drives usage: context sources, wake-ups, cache misses, tools and skills
    --exclude-directory PREFIX  leave out sessions whose directory starts with PREFIX
    --prices FILE             list prices per model, for USD estimates
    --split DATE_TIME         also compare before and after this time
    --tool-time               add tool run time: per tool, slowest calls, repeated shell commands
                              (full masked command, grouped by a keyed hash); one period only, not
                              with --vs or --split
    --vs previous|FROM..TO    compare with the same days just before, or with dates FROM..TO
    --last 7d, --this-week, --from/--to, --tz, --database, --json, --limit N
  usage-explorer context [--last 7d] [period] [options]
    starting context: the measured first prompt of each session, and the skill list's share
    --last 7d                 rolling days ending now (default: 7d; 1d–90d)
    --this-week, --from/--to  as for usage
    --ratio N                 tokens per character for estimates (default: 0.41; 0.05–1)
    --include-temp            count sessions in system temp directories (left out by default)
    --limit N                 skill rows to print (default: 25)
    --vs previous|FROM..TO    compare with the same days just before, or with dates FROM..TO
    --tz, --database, --json  as for usage
  usage-explorer sync [--check|--rebuild] [--database PATH]
  usage-explorer serve [--port PORT] [--database PATH] [--api-pricing]
  usage-explorer --help`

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

const STORE_COMMANDS: ReadonlySet<string> = new Set([
  "usage",
  "sessions",
  "session",
  "events",
  "cache",
  "sync",
  "drivers",
])

/** Runs one store command. The reports refresh the store first unless `--no-sync` is given. */
function storeCommand(
  command: string,
  args: Array<string>,
  output: { stdout: (text: string) => void; stderr: (text: string) => void },
) {
  switch (command) {
    case "usage":
      return executeUsage(args)
    case "cache":
      return executeCache(args)
    case "sessions":
      return executeSessions(args)
    case "session":
      return executeSession(args)
    case "events":
      // Rows are printed as each batch of trees is built, not after the whole period.
      return executeEvents(
        args,
        Date.now(),
        process.env,
        (chunk) => output.stdout(chunk),
        (text) => output.stderr(text),
      )
    case "drivers":
      return executeDrivers(args)
    default:
      return executeSync(args)
  }
}

/** Store commands: a data failure is exit 1; the message says what the user can do. */
/** SQLite and file-system codes that mean the cache folder cannot be written. */
const WRITE_CODES = new Set(["EACCES", "EPERM", "EROFS", "ENOSPC", "EDQUOT"])
const WRITE_CODE_PREFIXES = ["SQLITE_READONLY", "SQLITE_CANTOPEN", "SQLITE_FULL"]

function isWriteProblem(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false
  }
  const code = error.code
  return (
    typeof code === "string" &&
    (WRITE_CODES.has(code) || WRITE_CODE_PREFIXES.some((prefix) => code.startsWith(prefix)))
  )
}

/**
 * The store commands write the usage store, so each failure names what to do. A cache folder that
 * cannot be written is named with its path. An older OpenCode schema is named as a store need, since
 * the plugin reads less of it.
 */
function storeFailureMessage(error: unknown): string {
  if (error instanceof UsageArgumentError || error instanceof StoreError) {
    return error.message
  }
  if (error instanceof DbError && error.code === "unsupported-schema") {
    return `${error.message} The usage store also needs OpenCode's project table and message sequence numbers, which the plugin does not read.`
  }
  if (error instanceof DbError) {
    return usageFailureMessage(error)
  }
  if (isWriteProblem(error)) {
    return `Could not write the usage store in ${storeDir()}. The usage commands need that cache folder to be writable: make it writable, or set XDG_CACHE_HOME to another folder. --no-sync reads an existing store without writing.`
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
  if (command === "context") {
    // Reads OpenCode's database directly and keeps no store, so it has no store-only advice.
    try {
      if (rest.includes("--help") || rest.includes("-h")) {
        output.stdout(`${HELP}\n`)
        return 0
      }
      const report = await executeContext(rest)
      output.stdout(report.stdout)
      return report.exitCode
    } catch (error) {
      output.stderr(`${usageFailureMessage(error)}\n`)
      return error instanceof UsageArgumentError ? 2 : 1
    }
  }
  if (STORE_COMMANDS.has(command)) {
    try {
      if (rest.includes("--help") || rest.includes("-h")) {
        output.stdout(`${HELP}\n`)
        return 0
      }
      const report = await storeCommand(command, rest, output)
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
