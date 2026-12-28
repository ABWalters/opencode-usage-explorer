import type { Database } from "bun:sqlite"
import { estimateApiCost } from "../../model/api-pricing.ts"
import type { PricingObject } from "../../model/api-pricing.ts"
import { isTempDirectory } from "../../model/temp-dirs.ts"
import { QUARTER } from "../../shared/time.ts"
import { COUNTED_FROM, COUNTED_WHERE, tokenCount } from "./usage-sql.ts"
import type { Range } from "./usage-sql.ts"

/** A recorded model id, its rates, and the factor a Fast mode variant applies to them. */
export type ApiPricingModel = { id: string; pricing?: PricingObject | null; multiplier?: number }
export type ApiPricingScope =
  | { range: Range; focus?: ApiPricingFocus; excludeTemp?: boolean }
  | {
      sessionIds: Array<string>
      window?: { from: number; to: number }
      focus?: ApiPricingFocus
      excludeTemp?: boolean
    }
type ApiPricingFocus =
  | { kind: "model"; model: string }
  | { kind: "agent"; agent: string }
  | { kind: "other"; namedModels?: Array<string>; namedAgents?: Array<string> }

type ApiPricingGroup = {
  q: number
  provider: string
  model: string
  /** The `--price-as` target whose rates price the group; absent when the group prices itself. */
  priceModel?: string
  agent: string
  amount: number
  priced: number
  unpriced: number
  unknownRoute: number
}

type UsageRow = {
  time: number
  provider: string
  model: string
  agent: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  route: "subscription" | "api" | "unknown"
}

const marksOf = (values: Array<unknown>) => values.map(() => "?").join(",")
const tokensOf = (row: UsageRow) => ({
  input: row.input,
  output: row.output,
  reasoning: row.reasoning,
  cacheRead: row.cacheRead,
  cacheWrite: row.cacheWrite,
})

/**
 * The `provider/model=target` pairs of a request as a map from each source route to the model ID
 * whose list rates price it. A pair without `=` is ignored.
 */
export function priceAsMap(pairs: Array<string> | undefined): Map<string, string> {
  return new Map(
    (pairs ?? []).flatMap((pair) => {
      const at = pair.indexOf("=")
      return at > 0
        ? [
            [
              pair.slice(0, at),
              pair
                .slice(at + 1)
                .split("/")
                .pop() ?? "",
            ],
          ]
        : []
    }),
  )
}

/**
 * The provider of each `--price-as` target, keyed by the target's model ID as `priceAsMap` names
 * it: `anthropic/claude-x` maps `claude-x` to `anthropic`. A pair without `=` is ignored.
 */
export function priceAsProviders(pairs: Array<string> | undefined): Map<string, string> {
  return new Map(
    (pairs ?? []).flatMap((pair) => {
      const at = pair.indexOf("=")
      const [provider, model, ...rest] = at > 0 ? pair.slice(at + 1).split("/") : []
      return provider && model && rest.length === 0 ? [[model, provider]] : []
    }),
  )
}

/**
 * Price eligible OpenAI and claude-agent messages and return only quarter/model/agent aggregates.
 * A route named in `priceAs` is priced at its target's list rates, whatever its credential.
 */
export function readApiPricing(
  db: Database,
  models: Array<ApiPricingModel>,
  scope: ApiPricingScope,
  priceAs: Map<string, string> = new Map(),
): Array<ApiPricingGroup> {
  const byId = new Map(models.map((model) => [model.id, model]))
  const grouped = new Map<string, ApiPricingGroup>()
  readRows(db, scope, (source) => {
    const target = priceAs.get(`${source.provider}/${source.model}`)
    const row: UsageRow = target === undefined ? source : { ...source, route: "subscription" }
    const key = `${Math.floor(row.time / QUARTER)}\u0000${row.provider}\u0000${row.model}\u0000${row.agent}`
    let group = grouped.get(key)
    if (!group) {
      group = {
        q: Math.floor(row.time / QUARTER),
        provider: row.provider,
        model: row.model,
        agent: row.agent,
        amount: 0,
        priced: 0,
        unpriced: 0,
        unknownRoute: 0,
        ...(target === undefined ? {} : { priceModel: target }),
      }
      grouped.set(key, group)
    }
    if (row.route === "unknown") {
      group.unknownRoute++
    } else if (row.route === "subscription") {
      const model = byId.get(target ?? row.model)
      const amount = estimateApiCost(tokensOf(row), model?.pricing, model?.multiplier)
      if (amount === undefined) {
        group.unpriced++
      } else {
        group.priced++
        group.amount += amount
      }
    }
  })
  return [...grouped.values()].filter(
    (group) => group.priced + group.unpriced + group.unknownRoute > 0,
  )
}

/**
 * The IDs of sessions run in a temp directory, read live from OpenCode's session table. The same
 * rule as the store's totals, applied here so an estimate covers the sessions the totals cover.
 */
function tempSessionIdsLive(db: Database): Array<string> {
  const rows = db
    .query("SELECT id, directory FROM session_v2 WHERE directory IS NOT NULL")
    .all() as Array<{ id: string; directory: string }>
  return rows.filter((row) => isTempDirectory(row.directory)).map((row) => row.id)
}

function readRows(db: Database, scope: ApiPricingScope, consume: (row: UsageRow) => void): void {
  const isRange = "range" in scope
  const sessionMarks = isRange ? "" : marksOf(scope.sessionIds)
  const temp = scope.excludeTemp === true ? tempSessionIdsLive(db) : []
  const tempSql = temp.length > 0 ? ` AND m.session_id NOT IN (${marksOf(temp)})` : ""
  const span = isRange
    ? `m.time_created >= ? AND m.time_created <= ?${tempSql}`
    : `m.session_id IN (${sessionMarks})${
        scope.window ? " AND m.time_created >= ? AND m.time_created < ?" : ""
      }${tempSql}`
  const spanParams = isRange
    ? [scope.range.from, scope.range.to, ...temp]
    : [...scope.sessionIds, ...(scope.window ? [scope.window.from, scope.window.to] : []), ...temp]
  const focus = scope.focus
  const agent = "coalesce(nullif(json_extract(m.data, '$.agent'), ''), 'unknown')"
  const focusParts: Array<string> = []
  const focusParams: Array<string> = []
  if (focus?.kind === "model") {
    focusParts.push(
      "json_extract(m.data, '$.model.providerID') || '/' || json_extract(m.data, '$.model.id') = ?",
    )
    focusParams.push(focus.model)
  } else if (focus?.kind === "agent") {
    focusParts.push(`${agent} = ?`)
    focusParams.push(focus.agent)
  } else if (focus?.kind === "other") {
    if (focus.namedModels?.length) {
      focusParts.push(
        `json_extract(m.data, '$.model.providerID') || '/' || json_extract(m.data, '$.model.id') NOT IN (${marksOf(focus.namedModels)})`,
      )
      focusParams.push(...focus.namedModels)
    }
    if (focus.namedAgents?.length) {
      focusParts.push(`${agent} NOT IN (${marksOf(focus.namedAgents)})`)
      focusParams.push(...focus.namedAgents)
    }
  }
  const focusSql = focusParts.length ? ` AND ${focusParts.join(" AND ")}` : ""
  const usage = `
    SELECT m.time_created AS time, json_extract(m.data, '$.model.providerID') AS provider,
      json_extract(m.data, '$.model.id') AS model,
      coalesce(json_extract(m.data, '$.agent'), '') AS agent,
      __ROUTE__ AS route,
      ${tokenCount("$.tokens.input")} AS input,
      ${tokenCount("$.tokens.output")} AS output,
      ${tokenCount("$.tokens.reasoning")} AS reasoning,
      ${tokenCount("$.tokens.cache.read")} AS cacheRead,
      ${tokenCount("$.tokens.cache.write")} AS cacheWrite
    FROM ${COUNTED_FROM} __CREDENTIAL_JOIN__
    WHERE ${COUNTED_WHERE} AND ${span}${focusSql}
      AND json_extract(m.data, '$.model.providerID') IN ('openai', 'claude-agent')
      AND json_type(m.data, '$.model.id') = 'text'
      AND length(trim(json_extract(m.data, '$.model.id'))) > 0
      AND json_type(m.data, '$.cost') IN ('integer', 'real')
      AND json_extract(m.data, '$.cost') = 0
      AND json_extract(m.data, '$.tokens') IS NOT NULL
      AND (${tokenCount("$.tokens.input")} + ${tokenCount("$.tokens.output")}
        + ${tokenCount("$.tokens.reasoning")} + ${tokenCount("$.tokens.cache.read")}
        + ${tokenCount("$.tokens.cache.write")}) > 0`
  const params = [...spanParams, ...focusParams]
  try {
    for (const row of db
      .query(
        usage
          .replace(
            "__ROUTE__",
            `CASE WHEN json_extract(m.data, '$.model.providerID') = 'claude-agent'
              THEN 'unknown' ELSE (${routeSql()}) END`,
          )
          .replace(
            "__CREDENTIAL_JOIN__",
            "LEFT JOIN credential c ON c.id = json_extract(m.data, '$.credentialID')",
          )
          .concat(" ORDER BY time"),
      )
      .iterate(...params) as Iterable<UsageRow>) {
      consume(row)
    }
  } catch (error) {
    // Older or partial databases may not have credential storage; their route is unknown.
    if (
      !(error instanceof Error) ||
      !/no such table: credential|no such column: c\.(id|value|integration_id)/.test(error.message)
    ) {
      throw error
    }
    for (const row of db
      .query(
        usage
          .replace("__ROUTE__", "'unknown'")
          .replace("__CREDENTIAL_JOIN__", "")
          .concat(" ORDER BY time"),
      )
      .iterate(...params) as Iterable<UsageRow>) {
      consume(row)
    }
  }
}

function routeSql(): string {
  return `CASE
    WHEN c.id IS NULL OR NOT json_valid(c.value) THEN 'unknown'
    WHEN c.integration_id = 'openai' AND json_extract(c.value, '$.type') = 'oauth'
      AND json_extract(c.value, '$.methodID') IN
        ('chatgpt-browser', 'chatgpt-headless', 'chatgpt-token-sharing') THEN 'subscription'
    WHEN c.integration_id = 'openai' AND json_extract(c.value, '$.type') = 'key'
      AND json_type(c.value, '$.key') = 'text'
      AND length(trim(json_extract(c.value, '$.key'))) > 0 THEN 'api'
    ELSE 'unknown'
  END`
}
