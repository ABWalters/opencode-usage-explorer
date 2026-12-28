import { PROVIDER_ID } from "../shared/provider-id.ts"
import { UsageArgumentError } from "./period.ts"
import { parseVs } from "./compare-period.ts"
import type { Vs } from "./compare-period.ts"
import type { PeriodInput } from "./store-read.ts"
import { DEFAULT_LIMIT, definedOnly, scan, text, wholeNumber } from "./store-args.ts"
import type { Flags } from "./store-args.ts"

/** `tree` is a session tree (a root and its subagents); `cache --by session` is per session. */
const USAGE_GROUPINGS = ["model", "agent", "tree", "project", "day", "week", "month"] as const
export type UsageGroupBy = (typeof USAGE_GROUPINGS)[number]

/** The groupings by local date. Their buckets cut the periods, so a comparison cannot line them up. */
const TIME_GROUPINGS: ReadonlyArray<UsageGroupBy> = ["day", "week", "month"]

const SESSION_SORTS = ["cost", "tokens", "resent", "start", "end", "busy", "tool"] as const
export type SessionSort = (typeof SESSION_SORTS)[number]

/** Flags shared by the store reports: the period, the zone, the store, and the output. */
const PERIOD_FLAGS = [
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
] as const

const USAGE_FLAGS: ReadonlySet<string> = new Set([
  ...PERIOD_FLAGS,
  "--by",
  "--api-pricing",
  "--price-as",
  "--vs",
])
const SESSIONS_FLAGS: ReadonlySet<string> = new Set([
  ...PERIOD_FLAGS,
  "--sort",
  "--api-pricing",
  "--price-as",
])
const SESSION_FLAGS: ReadonlySet<string> = new Set([
  ...PERIOD_FLAGS,
  "--timeline",
  "--api-pricing",
  "--price-as",
])

const isGrouping = (value: string): value is UsageGroupBy =>
  USAGE_GROUPINGS.some((name) => name === value)
const isSort = (value: string): value is SessionSort => SESSION_SORTS.some((name) => name === value)

export type ReportOptions = {
  period: PeriodInput
  database?: string
  json: boolean
  noSync: boolean
  /** Whether sessions in system temp directories count. They are left out unless this is set. */
  includeTemp: boolean
  /** The `--limit` as given; each command decides what an absent limit means. */
  limit?: number
}

/** The period, store and output flags every store report reads. `defaultAll` covers all history when no period is named. */
export function reportOptions(flags: Flags, defaultAll: boolean): ReportOptions {
  const last = text(flags, "--last")
  const from = text(flags, "--from")
  const to = text(flags, "--to")
  const thisWeek = flags.has("--this-week")
  const forms =
    Number(last !== undefined) +
    Number(thisWeek) +
    Number(from !== undefined || to !== undefined) +
    Number(flags.has("--all"))
  if (forms > 1 || (from === undefined) !== (to === undefined)) {
    throw new UsageArgumentError(
      "Choose one period: --last <Nd>, --this-week, --all, or both --from and --to.",
    )
  }
  const hasPeriod = forms > 0
  return {
    period: {
      thisWeek,
      all: flags.has("--all") || (defaultAll && !hasPeriod),
      ...definedOnly({ last, from, to, tz: text(flags, "--tz") }),
    },
    database: text(flags, "--database"),
    json: flags.has("--json"),
    noSync: flags.has("--no-sync"),
    includeTemp: flags.has("--include-temp"),
    limit: wholeNumber(text(flags, "--limit")),
  }
}

type UsageArgs = ReportOptions & {
  groupBy: UsageGroupBy
  apiPricing: boolean
  /** The `--price-as` pairs, each `provider/model=provider/model`; empty when not given. */
  priceAs: Array<string>
  limit: number
  vs: Vs | undefined
}

/** `--price-as FROM=TO[,FROM=TO…]`: each side is `provider/model`. Returns the pairs as given. */
export function parsePriceAs(value: string | undefined): Array<string> {
  if (value === undefined) {
    return []
  }
  const side = /^[^/=,\s]+\/[^/=,\s]+$/
  const pairs = value.split(",")
  for (const pair of pairs) {
    const [from, to, ...rest] = pair.split("=")
    if (
      from === undefined ||
      to === undefined ||
      rest.length > 0 ||
      !side.test(from) ||
      !side.test(to)
    ) {
      throw new UsageArgumentError(
        "--price-as takes provider/model=provider/model pairs, separated by commas.",
      )
    }
    // The target's provider is read from models.dev, so it must be a provider ID.
    if (!PROVIDER_ID.test(to.split("/")[0] ?? "")) {
      throw new UsageArgumentError(
        `--price-as target ${to} names a provider that models.dev does not use; use its provider ID, such as anthropic or openai.`,
      )
    }
  }
  return pairs
}

/**
 * The API-price options every report shares: the estimate is a live read, so it cannot run with
 * `--no-sync`, and `--price-as` changes only the estimate, so it needs `--api-pricing`.
 */
function apiPricingOf(
  flags: Flags,
  options: ReportOptions,
): { apiPricing: boolean; priceAs: Array<string> } {
  const apiPricing = flags.has("--api-pricing")
  if (options.noSync && apiPricing) {
    throw new UsageArgumentError(
      "--no-sync cannot be combined with --api-pricing: the estimate is always read live from OpenCode's database.",
    )
  }
  const priceAs = parsePriceAs(text(flags, "--price-as"))
  if (priceAs.length > 0 && !apiPricing) {
    throw new UsageArgumentError("--price-as needs --api-pricing: it only changes the estimate.")
  }
  return { apiPricing, priceAs }
}

/**
 * `usage` prints text rows up to `--limit` (default 50). Its JSON always lists every group, so
 * `--limit` cannot be given with `--json`. The API estimate is always a live read, so it has no
 * store step for `--no-sync` to skip.
 */
export function parseUsageArgs(args: Array<string>): UsageArgs {
  const flags = scan(args, USAGE_FLAGS)
  const by = text(flags, "--by") ?? "model"
  if (!isGrouping(by)) {
    throw new UsageArgumentError(`--by must be ${USAGE_GROUPINGS.join(", ")}.`)
  }
  const options = reportOptions(flags, false)
  if (options.json && options.limit !== undefined) {
    throw new UsageArgumentError(
      "--limit applies to text output. JSON always lists every group, so drop --limit or --json.",
    )
  }
  const { apiPricing, priceAs } = apiPricingOf(flags, options)
  const vs = parseVs(text(flags, "--vs"))
  if (vs !== undefined && TIME_GROUPINGS.some((name) => name === by)) {
    throw new UsageArgumentError(
      "--vs cannot be combined with --by day, week or month: a comparison needs groups that line up across the two periods. Use --by model, agent, tree or project.",
    )
  }
  return {
    ...options,
    groupBy: by,
    apiPricing,
    priceAs,
    limit: options.limit ?? DEFAULT_LIMIT,
    vs,
  }
}

type SessionsArgs = ReportOptions & {
  sort: SessionSort
  limit: number
  apiPricing: boolean
  /** The `--price-as` pairs, as `usage` takes them; empty when not given. */
  priceAs: Array<string>
}

export function parseSessionsArgs(args: Array<string>): SessionsArgs {
  const flags = scan(args, SESSIONS_FLAGS)
  const sort = text(flags, "--sort") ?? "tokens"
  if (!isSort(sort)) {
    throw new UsageArgumentError(`--sort must be one of ${SESSION_SORTS.join(", ")}.`)
  }
  const options = reportOptions(flags, false)
  const { apiPricing, priceAs } = apiPricingOf(flags, options)
  return { ...options, sort, apiPricing, priceAs, limit: options.limit ?? DEFAULT_LIMIT }
}

export type SessionArgs = ReportOptions & {
  id: string
  limit: number
  timeline: boolean
  apiPricing: boolean
  /** The `--price-as` pairs, as `usage` takes them; empty when not given. */
  priceAs: Array<string>
}

/**
 * `session <id>` takes one session ID first. Its period defaults to the whole history, and it
 * lists the whole tree unless `--limit` is given. A limit still keeps the root and the requested
 * session. With `--timeline` it lists the tree's entries in time order instead, and `--limit`
 * keeps the first entries.
 */
export function parseSessionArgs(args: Array<string>): SessionArgs {
  const [id, ...rest] = args
  if (id === undefined || id === "" || id.startsWith("--")) {
    throw new UsageArgumentError("session needs a session ID, for example: session <id>.")
  }
  const flags = scan(rest, SESSION_FLAGS)
  const options = reportOptions(flags, true)
  const { apiPricing, priceAs } = apiPricingOf(flags, options)
  const timeline = flags.has("--timeline")
  if (timeline && apiPricing) {
    throw new UsageArgumentError("--api-pricing applies to the tree report, not to --timeline.")
  }
  return {
    ...options,
    id,
    limit: options.limit ?? Number.POSITIVE_INFINITY,
    timeline,
    apiPricing,
    priceAs,
  }
}
