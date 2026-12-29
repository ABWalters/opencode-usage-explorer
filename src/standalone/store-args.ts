import { UsageArgumentError } from "./period.ts"
import { parseVs } from "./compare-period.ts"
import type { Vs } from "./compare-period.ts"
import type { CacheGroupBy } from "../server/db/store/query.ts"

export type CacheArgs = {
  groupBy: CacheGroupBy
  last?: string
  thisWeek: boolean
  from?: string
  to?: string
  all: boolean
  tz?: string
  database?: string
  json: boolean
  noSync: boolean
  includeTemp: boolean
  limit: number
}

type SyncArgs = { check: boolean; rebuild: boolean; database?: string }

export const DEFAULT_LIMIT = 50
const DEFAULT_SKILL_LIMIT = 25
const MAX_LIMIT = 10_000

/** Flags that take no value. Every other flag takes exactly one. */
const SWITCHES: ReadonlySet<string> = new Set([
  "--this-week",
  "--all",
  "--json",
  "--no-sync",
  "--check",
  "--rebuild",
  "--roots",
  "--api-pricing",
  "--include-temp",
  "--timeline",
  "--tool-time",
  "--text",
  "--full-text",
  "--turns",
  "--changed",
])

const CACHE_FLAGS: ReadonlySet<string> = new Set([
  "--by",
  "--last",
  "--this-week",
  "--from",
  "--to",
  "--all",
  "--tz",
  "--database",
  "--json",
  "--no-sync",
  "--limit",
  "--include-temp",
])

const SYNC_FLAGS: ReadonlySet<string> = new Set(["--check", "--rebuild", "--database"])

/** The flags as given: a switch maps to `true`, a valued flag to its value. */
export type Flags = Map<string, string | true>

export function scan(args: Array<string>, allowed: ReadonlySet<string>): Flags {
  const flags: Flags = new Map()
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? ""
    if (!allowed.has(arg)) {
      throw new UsageArgumentError(`Unknown option "${arg}".`)
    }
    if (flags.has(arg)) {
      throw new UsageArgumentError(`Option ${arg} may be used only once.`)
    }
    if (SWITCHES.has(arg)) {
      flags.set(arg, true)
      continue
    }
    const value = args[i + 1]
    if (!value || value.startsWith("--")) {
      throw new UsageArgumentError(`${arg} needs a value.`)
    }
    flags.set(arg, value)
    i++
  }
  return flags
}

/** The value of a valued flag, or undefined when it is absent. */
export function text(flags: Flags, name: string): string | undefined {
  const value = flags.get(name)
  return typeof value === "string" ? value : undefined
}

function isGroupBy(value: string): value is CacheGroupBy {
  return value === "model" || value === "agent" || value === "session" || value === "trigger"
}

export function parseCacheArgs(args: Array<string>): CacheArgs {
  const flags = scan(args, CACHE_FLAGS)
  const by = text(flags, "--by") ?? "model"
  if (!isGroupBy(by)) {
    throw new UsageArgumentError("--by must be model, agent, session or trigger.")
  }
  const parsed: CacheArgs = {
    groupBy: by,
    thisWeek: flags.has("--this-week"),
    all: flags.has("--all"),
    json: flags.has("--json"),
    noSync: flags.has("--no-sync"),
    includeTemp: flags.has("--include-temp"),
    limit: wholeNumber(text(flags, "--limit")) ?? DEFAULT_LIMIT,
  }
  const optional = {
    last: text(flags, "--last"),
    from: text(flags, "--from"),
    to: text(flags, "--to"),
    tz: text(flags, "--tz"),
    database: text(flags, "--database"),
  }
  return { ...parsed, ...definedOnly(optional) }
}

export function parseSyncArgs(args: Array<string>): SyncArgs {
  const flags = scan(args, SYNC_FLAGS)
  if (flags.has("--check") && flags.has("--rebuild")) {
    throw new UsageArgumentError("Choose one of --check or --rebuild.")
  }
  const database = text(flags, "--database")
  return {
    check: flags.has("--check"),
    rebuild: flags.has("--rebuild"),
    ...(database === undefined ? {} : { database }),
  }
}

type ContextArgs = {
  last?: string
  thisWeek: boolean
  from?: string
  to?: string
  tz?: string
  database?: string
  json: boolean
  limit: number
  includeTemp: boolean
  /** The `--ratio` override, or undefined: each provider then uses its own ratio. */
  ratio: number | undefined
  vs: Vs | undefined
}

const CONTEXT_FLAGS: ReadonlySet<string> = new Set([
  "--last",
  "--this-week",
  "--from",
  "--to",
  "--tz",
  "--database",
  "--json",
  "--limit",
  "--include-temp",
  "--ratio",
  "--vs",
])

export function parseContextArgs(args: Array<string>): ContextArgs {
  const flags = scan(args, CONTEXT_FLAGS)
  const optional = {
    last: text(flags, "--last"),
    from: text(flags, "--from"),
    to: text(flags, "--to"),
    tz: text(flags, "--tz"),
    database: text(flags, "--database"),
  }
  return {
    thisWeek: flags.has("--this-week"),
    json: flags.has("--json"),
    limit: wholeNumber(text(flags, "--limit")) ?? DEFAULT_SKILL_LIMIT,
    includeTemp: flags.has("--include-temp"),
    ratio: tokensPerChar(text(flags, "--ratio")),
    vs: parseVs(text(flags, "--vs")),
    ...definedOnly(optional),
  }
}

/**
 * Tokens per character from 0.05 to 1, or undefined when the flag is absent: each provider then
 * uses its own ratio (see `PROMPT_TOKENS_PER_CHAR_BY_PROVIDER`).
 */
function tokensPerChar(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined
  }
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0.05 || number > 1) {
    throw new UsageArgumentError("--ratio must be a number from 0.05 to 1.")
  }
  return number
}

/** Keeps only the keys that have a value, so an absent option stays absent. */
export function definedOnly<T extends Record<string, string | undefined>>(
  values: T,
): { [K in keyof T]?: string } {
  const kept: Partial<Record<keyof T, string>> = {}
  for (const key of Object.keys(values) as Array<keyof T>) {
    const value = values[key]
    if (value !== undefined) {
      kept[key] = value
    }
  }
  return kept
}

/** A whole number from 1 to the maximum, or undefined when the flag is absent. */
export function wholeNumber(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined
  }
  const number = Number(value)
  if (!/^\d+$/.test(value) || number < 1 || number > MAX_LIMIT) {
    throw new UsageArgumentError(`--limit must be a whole number from 1 to ${MAX_LIMIT}.`)
  }
  return number
}
