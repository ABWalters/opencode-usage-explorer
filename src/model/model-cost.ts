import type { GroupTotals } from "./buckets.ts"
import type { ApiPricingModelResult } from "../wire/api-pricing.ts"
import { MODEL_OVERFLOW_KEY } from "./model-key.ts"

export type ModelCostRow = {
  row: GroupTotals
  amount: number | null
  estimate: number
  priced: number
  unpriced: number
  unknownRoute: number
}

type PricingModelGroup = {
  provider: string
  model: string
  amount: number
  priced: number
  unpriced: number
  unknownRoute: number
}

/** Return one partition per requested provider-qualified model plus a distinct synthetic overflow. */
export function pricingModelPartitions(
  groups: Array<PricingModelGroup>,
  named: Set<string> | undefined,
  includeOther: boolean,
): Array<ApiPricingModelResult> {
  const grouped = new Map<string, ApiPricingModelResult>()
  for (const group of groups) {
    const key = `${group.provider}/${group.model}`
    const bucket = named?.has(key) ? key : includeOther ? MODEL_OVERFLOW_KEY : undefined
    if (!bucket) {
      continue
    }
    const value = grouped.get(bucket) ?? {
      key: bucket,
      cost: 0,
      priced: 0,
      unpriced: 0,
      unknownRoute: 0,
    }
    value.cost += group.amount
    value.priced += group.priced
    value.unpriced += group.unpriced
    value.unknownRoute += group.unknownRoute
    grouped.set(bucket, value)
  }
  const keys = [...(named ?? []), ...(includeOther ? [MODEL_OVERFLOW_KEY] : [])]
  return keys.map(
    (key) =>
      grouped.get(key) ?? {
        key,
        cost: 0,
        priced: 0,
        unpriced: 0,
        unknownRoute: 0,
      },
  )
}

/**
 * The Model Cost table uses recorded cost plus only priced API-equivalent messages. A row with
 * excluded messages and no recorded spend is absent from the known-value ranking, not a $0 row.
 */
export function modelCostRows(
  rows: Array<GroupTotals>,
  keys: Array<string | undefined>,
  pricing: Array<ApiPricingModelResult> | undefined,
  available: boolean,
): Array<ModelCostRow> {
  const rates = new Map(pricing?.map((row) => [row.key, row]))
  return rows.map((row) => {
    const key = keys[row.group]
    const partition = available && key ? rates.get(key) : undefined
    const priced = partition?.priced ?? 0
    const unpriced = partition?.unpriced ?? 0
    const unknownRoute = partition?.unknownRoute ?? 0
    const estimate = priced > 0 ? (partition?.cost ?? 0) : 0
    const excluded = unpriced + unknownRoute > 0
    const amount = priced > 0 ? row.cost + estimate : excluded && row.cost === 0 ? null : row.cost
    return { row, amount, estimate, priced, unpriced, unknownRoute }
  })
}

/** Sort by the value the Model Cost column actually displays; unpriced zero rows sort last. */
export function rankModelCost(rows: Array<ModelCostRow>): Array<ModelCostRow> {
  return rows
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        (b.item.amount ?? Number.NEGATIVE_INFINITY) - (a.item.amount ?? Number.NEGATIVE_INFINITY) ||
        a.index - b.index,
    )
    .map(({ item }) => item)
}

export const modelCostTotal = (rows: Array<ModelCostRow>) =>
  rows.reduce((total, item) => total + (item.amount ?? 0), 0)

/** A missing value means every row is unknown; a genuine known zero remains zero. */
export const modelCostAmount = (rows: Array<ModelCostRow>) =>
  rows.some((item) => item.amount !== null) ? modelCostTotal(rows) : null

export const modelCostShare = (row: ModelCostRow, total: number) =>
  row.amount === null || total <= 0 ? 0 : row.amount / total
