import { promptOf } from "./prices.ts"
import type { Cost } from "./prices.ts"
import type { Request } from "./types.ts"

/** Token and list-price sums over a set of requests. */
export type Sum = {
  requests: number
  /** Requests of a model with no rates: their cost is missing from `usd`. */
  unpriced: number
  input: number
  cacheWrite: number
  cacheRead: number
  output: number
  reasoning: number
  usd: number
  promptUsd: number
  cacheReadUsd: number
  cacheWriteUsd: number
  outputUsd: number
}

export const emptySum = (): Sum => ({
  requests: 0,
  unpriced: 0,
  input: 0,
  cacheWrite: 0,
  cacheRead: 0,
  output: 0,
  reasoning: 0,
  usd: 0,
  promptUsd: 0,
  cacheReadUsd: 0,
  cacheWriteUsd: 0,
  outputUsd: 0,
})

export function addRequest(sum: Sum, request: Request, cost: Cost | undefined) {
  sum.requests++
  sum.input += request.input
  sum.cacheWrite += request.cacheWrite
  sum.cacheRead += request.cacheRead
  sum.output += request.output
  sum.reasoning += request.reasoning
  if (!cost) {
    sum.unpriced++
    return
  }
  const prompt = cost.input + cost.cacheRead + cost.cacheWrite
  sum.promptUsd += prompt
  sum.cacheReadUsd += cost.cacheRead
  sum.cacheWriteUsd += cost.cacheWrite
  sum.outputUsd += cost.output
  sum.usd += prompt + cost.output
}

const isSumKey = (key: string): key is keyof Sum => key in emptySum()

export function mergeSum(into: Sum, from: Sum) {
  for (const key of Object.keys(from).filter(isSumKey)) {
    into[key] += from[key]
  }
}

/** The mean prompt in tokens over the requests, or null when there are no requests. */
export const meanPrompt = (sum: Sum): number | null =>
  sum.requests === 0 ? null : promptOf(sum) / sum.requests

/** The value for `key`, made on first use. */
export function at<T>(map: Map<string, T>, key: string, make: () => T): T {
  let value = map.get(key)
  if (value === undefined) {
    value = make()
    map.set(key, value)
  }
  return value
}

/** The label of the first band whose limit is above `value`; the last label past every limit. */
export function band(value: number, limits: Array<[number, string]>, last: string): string {
  return limits.find(([limit]) => value < limit)?.[1] ?? last
}

/** The upper middle value, or null when there are no values. */
export function median(values: Array<number>): number | null {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length === 0 ? null : (sorted[Math.floor(sorted.length / 2)] ?? null)
}
