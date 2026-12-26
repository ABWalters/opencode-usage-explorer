import { costOf } from "./prices.ts"
import type { Prices } from "./prices.ts"
import { addRequest, at, emptySum } from "./sums.ts"
import type { Sum } from "./sums.ts"
import type { AgentRow } from "./types.ts"

/**
 * Totals per agent, root and child apart. Rows are sums over many requests, so a rate that
 * depends on one request's prompt length (`above`) is not applied here.
 */
export function compareAgents(rows: Array<AgentRow>, prices: Prices) {
  const groups = new Map<string, Sum>()
  for (const row of rows) {
    const key = `${row.agent || "(none)"} · ${row.root ? "root" : "child"}`
    const sum = at(groups, key, emptySum)
    const rate = prices[`${row.provider}/${row.model}`]
    const flat = rate ? { [`${row.provider}/${row.model}`]: { ...rate, above: undefined } } : {}
    const request = {
      kind: "request" as const,
      start: 0,
      model: `${row.provider}/${row.model}`,
      variant: "",
      agent: row.agent,
      finish: "",
      input: row.input,
      cacheRead: row.cacheRead,
      cacheWrite: row.cacheWrite,
      output: row.output,
      reasoning: row.reasoning,
      textChars: 0,
      reasoningChars: 0,
      tools: [],
    }
    addRequest(sum, request, costOf(flat, request))
    sum.requests += row.requests - 1
    if (!rate) {
      sum.unpriced += row.requests - 1
    }
  }
  return [...groups]
    .map(([name, sum]) => ({ name, ...sum }))
    .sort((a, b) => b.usd - a.usd || b.cacheRead - a.cacheRead)
}
