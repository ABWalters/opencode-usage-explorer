import { readMeta } from "../server/db/store/schema.ts"
import { firstCreated } from "../server/db/store/query.ts"
import { sessionRows, sessionSums, tempSessionIds } from "../server/db/store/usage-query.ts"
import { memberEvents, memberRequests, memberWork } from "../server/db/store/session-query.ts"
import { sessionTree } from "../server/db/readers/tree.ts"
import { elapsed } from "../model/duration.ts"
import { localDate, rootOf } from "../model/usage-groups.ts"
import type { SessionRow } from "../model/usage-groups.ts"
import { StoreError } from "../server/db/store/sync.ts"
import { clipSpan, questionSpans, wallSplit } from "../model/tree-wall.ts"
import type { Span } from "../model/tree-wall.ts"
import { agentModelRollup, delegationRollup, rowKeyOf } from "../model/session-rollup.ts"
import type { AgentModelRow, DelegationRow } from "../model/session-rollup.ts"
import { UNKNOWN_AGENT } from "../model/agent-key.ts"
import { modelKey } from "../model/model-key.ts"
import type { ResolvedPeriod } from "./period.ts"
import { assertPriceAsMatched, priceAsJson, priceAsNote, unmatchedPriceAs } from "./price-as.ts"
import {
  inSnapshot,
  liveTitles,
  liveToolCalls,
  openCommandStore,
  storePeriod,
} from "./store-read.ts"
import { parseSessionArgs } from "./usage-args.ts"
import type { SessionArgs } from "./usage-args.ts"
import type { Config } from "../server/options.ts"
import { coverageOf, estimateText, withEstimator } from "./api-estimates.ts"
import type { ApiEstimate, EstimateDeps } from "./api-estimates.ts"
import { compactionCostText, formatRecordedOrDash } from "./usd.ts"
import { isoOrNull, syncedText } from "./sessions-command.ts"
import { compactionsOf, membersTotals, memberDetails } from "./session-members.ts"
import type { Member, TreeView } from "./session-members.ts"
import { timelineEntries, timelineStdout } from "./session-timeline.ts"
import { activityOf, windowedTools } from "./tree-activity.ts"
import type { SessionToolCall } from "../server/db/readers/tool-time.ts"

/** The `session --json` schema, versioned from 1 with the other phase 2 reports. */
const SCHEMA_VERSION = 1

/**
 * The members a limit keeps, in tree order. The root and the requested session are always kept,
 * even when the limit is smaller; the rest fill up the remaining room in order.
 */
function keepMembers<T extends { id: string }>(
  members: Array<T>,
  limit: number,
  keep: Set<string>,
): Array<T> {
  let room = Math.max(0, limit - keep.size)
  return members.filter((member) => {
    if (keep.has(member.id)) {
      return true
    }
    if (room === 0) {
      return false
    }
    room--
    return true
  })
}

/** Siblings are ordered by creation time, then by ID, so the tree reads the same every time. */
const byCreatedThenId = (a: SessionRow, b: SessionRow) =>
  a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Reads the tree in one store snapshot, so a refresh cannot split its figures. */
function readTree(
  store: Parameters<typeof sessionRows>[0],
  sessionId: string,
  period: ResolvedPeriod,
  syncedAt: number | null,
  includeTemp: boolean,
): TreeView {
  const rows = sessionRows(store)
  if (!rows.some((row) => row.id === sessionId)) {
    throw new StoreError(`No session has the ID "${sessionId}" in OpenCode's data.`)
  }
  const parents = new Map(rows.map((row) => [row.id, row.parentId]))
  const root = rootOf(sessionId, parents)
  // A session named here is read with its tree, even when it runs in a temp directory: naming it
  // is the request for it. Other temp sessions of the tree stay out unless `--include-temp` is given.
  const showAll = includeTemp || tempSessionIds(store).has(sessionId)
  const window = { from: period.from, to: period.to, excludeTemp: !showAll }
  const sums = new Map(sessionSums(store, window).map((sum) => [sum.id, sum]))
  const byId = new Map(rows.map((row) => [row.id, row]))
  const treeIds = sessionTree(
    [...rows].sort(byCreatedThenId).map((row) => ({ id: row.id, parent_id: row.parentId })),
    root,
  )
  // Temp sessions of the tree are left out unless asked for, and counted for the report.
  const temp = showAll ? new Set<string>() : tempSessionIds(store)
  const ids = treeIds.filter((id) => !temp.has(id))
  return {
    period,
    root,
    rootProject: byId.get(root)?.project ?? null,
    members: ids.map((id) => ({
      id,
      parentId: byId.get(id)?.parentId ?? null,
      sum: sums.get(id),
    })),
    requests: memberRequests(store, ids, window),
    work: memberWork(store, ids, window),
    events: memberEvents(store, ids, window),
    syncedAt,
    excludedTemp: treeIds.length - ids.length,
  }
}

/**
 * `session <id>` shows the whole session tree that holds the given session: its root and every
 * subagent, one row each, in tree order. The default period is the whole history, as the plugin's
 * session view, and every member is listed unless `--limit` is given. A session ID the store does
 * not hold is an error, not an empty tree. `--timeline` lists the tree's entries in time order.
 */
export async function executeSession(
  args: Array<string>,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
  deps: EstimateDeps = {},
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseSessionArgs(args)
  const { config, store } = openCommandStore(parsed, now, env)
  let view: TreeView
  let unmatched: Array<string> = []
  try {
    view = inSnapshot(store, () => {
      const period = storePeriod(parsed.period, firstCreated(store), now)
      const tree = readTree(
        store,
        parsed.id,
        period,
        readMeta(store)?.syncedAt ?? null,
        parsed.includeTemp,
      )
      unmatched = unmatchedPriceAs(store, parsed.priceAs, tree.period)
      return tree
    })
  } finally {
    store.close()
  }
  assertPriceAsMatched(unmatched)
  const { period } = view
  const memberIds = view.members.map((member) => member.id)
  const calls = liveToolCalls(config.path, memberIds, { from: period.from, to: period.to })
  if (parsed.timeline) {
    return timelineStdout({
      id: parsed.id,
      json: parsed.json,
      limit: parsed.limit,
      view,
      work: view.work,
      events: view.events,
      sourcePath: config.path,
      calls,
    })
  }
  const estimate = parsed.apiPricing ? await treeEstimate(config, deps, view, parsed) : undefined
  const rowPrices = parsed.apiPricing ? await rowEstimates(config, deps, view, parsed) : undefined
  const details = memberDetails(memberIds, view.requests, view.events, calls)
  const shown = keepMembers(view.members, parsed.limit, new Set([view.root, parsed.id]))
  const titles = liveTitles(config.path, memberIds)
  const totals = membersTotals(view.members, details)
  const compaction = compactionsOf(view.events)
  const syncedAt = view.syncedAt === null ? null : new Date(view.syncedAt).toISOString()
  const truncated = view.members.length > shown.length
  const rootTitle = titles.get(view.root) || view.root
  const wall = wallOf(view, calls)
  const rollup = {
    agentModels: agentModelRollup(view.requests),
    delegations: delegationRollup(
      calls.map((call) => ({
        tool: call.tool,
        agent: call.agent,
        child: call.child,
        at: call.at,
      })),
    ),
  }
  const render = {
    view,
    titles,
    details,
    shown,
    totals,
    compaction,
    syncedAt,
    truncated,
    wall,
    rollup,
    estimate,
    rowPrices,
    priceAs: parsed.priceAs,
  }
  if (parsed.json) {
    return treeJson({ ...render, parsed })
  }
  return treeText({ ...render, rootTitle })
}

/**
 * The API-price estimate of the whole tree, as `sessions --api-pricing` prices a tree: the tree's
 * requests in the period, on the credential routes, with `--price-as` applied to each request.
 */
function treeEstimate(
  config: Config,
  deps: EstimateDeps,
  view: TreeView,
  parsed: SessionArgs,
): Promise<ApiEstimate> {
  const priced = parsed.priceAs.length > 0 ? { priceAs: parsed.priceAs } : {}
  return withEstimator(config, deps, (estimate) =>
    estimate({
      scope: "session",
      rootId: view.root,
      window: { from: view.period.from, to: view.period.to },
      excludeTemp: !parsed.includeTemp,
      ...priced,
    }),
  )
}

/**
 * The API-price estimate of each agent-and-model row of the tree, keyed by `rowKeyOf`. Each row is
 * one request to the estimate: the agent's requests on the row's model, in the tree and period,
 * priced as the tree estimate prices them, with `--price-as` applied. A row's requests add up to
 * its agent's share of the tree estimate. A row no request could price has no USD figure.
 */
function rowEstimates(
  config: Config,
  deps: EstimateDeps,
  view: TreeView,
  parsed: SessionArgs,
): Promise<Map<string, ApiEstimate>> {
  const pairs = new Map<string, { agent: string; model: string }>()
  for (const request of view.requests) {
    const agent = request.agent === "" ? UNKNOWN_AGENT : request.agent
    const model = modelKey(request.provider ?? "", request.model ?? "")
    // The normalized agent: the pricing filter matches `unknown` for a request with no agent.
    pairs.set(rowKeyOf(agent, model), { agent, model })
  }
  const priced = parsed.priceAs.length > 0 ? { priceAs: parsed.priceAs } : {}
  return withEstimator(config, deps, async (estimate) => {
    const rows = new Map<string, ApiEstimate>()
    for (const [key, { agent, model }] of pairs) {
      const result = await estimate({
        scope: "session",
        rootId: view.root,
        window: { from: view.period.from, to: view.period.to },
        excludeTemp: !parsed.includeTemp,
        focus: { kind: "agent", agent },
        models: [model],
        ...priced,
      })
      const row = result.models?.find((named) => named.key === model)
      rows.set(key, {
        usd: row !== undefined && row.priced > 0 ? row.cost : undefined,
        priced: row?.priced ?? 0,
        unpriced: row?.unpriced ?? 0,
        unknownRoute: row?.unknownRoute ?? 0,
      })
    }
    return rows
  })
}

/** The wall-time split of a tree: its busy, tool, model, waiting and idle time, in ms. */
type WallBlock = ReturnType<typeof wallSplit>

/**
 * The wall split of the tree. Waits are a question's span and each user turn's wait, which the
 * timeline model works out from its entries. The window runs over all of them and all the work.
 */
function wallOf(view: TreeView, calls: Array<SessionToolCall>): WallBlock {
  const window = { from: view.period.from, to: view.period.to }
  const activity = activityOf(view.work, view.events, calls, window)
  const entries = timelineEntries(view, view.work, view.events, calls)
  const waits: Array<Span> = [
    ...questionSpans(windowedTools(calls, window)),
    ...entries.flatMap((entry) => {
      if (entry.kind !== "user" || entry.waitMs <= 0) {
        return []
      }
      const span = clipSpan({ start: entry.at - entry.waitMs, end: entry.at }, window)
      return span === null ? [] : [span]
    }),
  ]
  return wallSplit({
    work: activity.work,
    tools: activity.tools,
    waits,
    waiting: activity.waiting,
    mixed: activity.mixed,
  })
}

/** Formats a tool run time, or a dash when there is none. */
const fmtTool = (ms: number) => (ms === 0 ? "–" : elapsed(ms))

type TreeRender = {
  view: TreeView
  titles: Map<string, string>
  details: ReturnType<typeof memberDetails>
  shown: Array<Member>
  totals: ReturnType<typeof membersTotals>
  compaction: ReturnType<typeof compactionsOf>
  syncedAt: string | null
  truncated: boolean
  wall: WallBlock
  rollup: { agentModels: Array<AgentModelRow>; delegations: Array<DelegationRow> }
  /** The tree's API-price estimate, when `--api-pricing` asked for one. */
  estimate: ApiEstimate | undefined
  /** Each agent-and-model row's estimate, when `--api-pricing` asked for one (see `rowKeyOf`). */
  rowPrices: Map<string, ApiEstimate> | undefined
  /** The `--price-as` pairs the estimate used; empty when not given. */
  priceAs: Array<string>
}

/**
 * The `session --json` report: the version 1 fields, then the additive ones. Compactions are given
 * once, in the top-level `compaction` block, outside the totals.
 */
function treeJson(r: TreeRender & { parsed: SessionArgs }): { stdout: string; exitCode: number } {
  const {
    view,
    titles,
    details,
    shown,
    totals,
    compaction,
    syncedAt,
    truncated,
    parsed,
    wall,
    rollup,
    estimate,
    rowPrices,
  } = r
  const { period } = view
  const report = {
    schemaVersion: SCHEMA_VERSION,
    requested: parsed.id,
    includeTemp: parsed.includeTemp,
    excluded: { temporaryDirectory: view.excludedTemp },
    root: { id: view.root, title: titles.get(view.root) || null, project: view.rootProject },
    period: {
      from: period.fromDate,
      to: period.toDate,
      timeZone: period.timeZone,
      kind: period.kind,
    },
    syncedAt,
    totals,
    ...(estimate
      ? { apiPricing: { usd: estimate.usd ?? null, coverage: coverageOf(estimate) } }
      : {}),
    ...(r.priceAs.length > 0 ? { priceAs: priceAsJson(r.priceAs) } : {}),
    compaction: {
      count: compaction.count,
      recordedUsd: compaction.recordedUsd,
      tokens: compaction.tokens,
    },
    sessions: shown.map((member) => {
      const detail = details.get(member.id)
      return {
        id: member.id,
        parentId: member.parentId,
        title: titles.get(member.id) || null,
        requests: member.sum?.requests ?? 0,
        tokens: member.sum?.tokens ?? 0,
        recordedUsd: member.sum?.cost ?? 0,
        resentTokens: member.sum?.resent ?? 0,
        misses: member.sum?.misses ?? 0,
        lastActive: isoOrNull(member.sum?.last ?? 0),
        agent: detail?.agent ?? null,
        models: detail?.models ?? [],
        start: isoOrNull(member.sum?.started ?? 0),
        end: isoOrNull(member.sum?.ended ?? 0),
        unpriced: member.sum?.unpriced ?? 0,
        toolMs: detail?.toolMs ?? 0,
        questionMs: detail?.questionMs ?? 0,
        compactions: detail?.compactions ?? 0,
      }
    }),
    // Added in this version: the tree's wall split and its rollups. Times are ms.
    wall: {
      startedAt: isoOrNull(wall.startedAt),
      endedAt: isoOrNull(wall.endedAt),
      wallMs: wall.wallMs,
      busyMs: wall.busyMs,
      toolBusyMs: wall.toolBusyMs,
      modelMs: wall.modelMs,
      waitingUserMs: wall.waitingUserMs,
      idleMs: wall.idleMs,
      // Added in this version: waiting inside busy time, never added to the wall. Work lies between
      // busy time less both (a lower bound) and busy time less `waitingMs` (an upper bound), since
      // `mixedWaitMs` is an upper bound on the waiting in mixed calls (see wait-kind.ts).
      waitingMs: wall.waitingMs,
      mixedWaitMs: wall.mixedWaitMs,
    },
    agentModels: rollup.agentModels.map((row) => {
      const price = rowPrices?.get(rowKeyOf(row.agent, row.model))
      return {
        agent: row.agent,
        model: row.model,
        requests: row.requests,
        tokens: row.tokens,
        meanPrompt: row.meanPrompt,
        peakPrompt: row.peakPrompt,
        // Added in this version, with `--api-pricing`: the row's API-price estimate.
        ...(price ? { apiPricing: { usd: price.usd ?? null, coverage: coverageOf(price) } } : {}),
      }
    }),
    delegations: rollup.delegations,
    truncated,
  }
  return { stdout: `${JSON.stringify(report)}\n`, exitCode: 0 }
}

/**
 * The text report: a header, one table row per session, then the totals that sit outside the
 * usage figures, the wall split, the rollups, and notes. The added lines go below the table, as the
 * usage reports do.
 */
function treeText(r: TreeRender & { rootTitle: string }): { stdout: string; exitCode: number } {
  const {
    view,
    titles,
    details,
    shown,
    totals,
    compaction,
    syncedAt,
    truncated,
    rootTitle,
    wall,
    rollup,
    rowPrices,
  } = r
  const { period } = view
  const priceNote = r.estimate || rowPrices ? priceAsNote(r.priceAs) : undefined
  const lines = [
    `Session tree ${rootTitle} · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${syncedText(syncedAt)}`,
    `Sessions ${totals.sessions.toLocaleString()} · Requests ${totals.requests.toLocaleString()} · Tokens ${totals.tokens.toLocaleString()} · Recorded USD: ${formatRecordedOrDash(totals.recordedUsd, totals.unpriced)} · Re-sent ${totals.resentTokens.toLocaleString()} tokens`,
    "",
    [
      "ID",
      "Parent",
      "Title",
      "Requests",
      "Tokens",
      "Recorded USD",
      "Re-sent tokens",
      "Misses",
      "Last active",
      "Agent",
      "Models",
      "Start",
      "End",
      "Unpriced",
      "Tool time",
      "Question wait",
      "Compactions",
    ].join("\t"),
    ...shown.map((member) => {
      const sum = member.sum
      const detail = details.get(member.id)
      return [
        member.id,
        member.parentId ?? "",
        titles.get(member.id) || "(no title)",
        (sum?.requests ?? 0).toLocaleString(),
        (sum?.tokens ?? 0).toLocaleString(),
        formatRecordedOrDash(sum?.cost ?? 0, sum?.unpriced ?? 0),
        (sum?.resent ?? 0).toLocaleString(),
        (sum?.misses ?? 0).toLocaleString(),
        sum ? localDate(sum.last, period.timeZone) : "",
        detail?.agent ?? "",
        (detail?.models ?? []).join(", "),
        sum ? localDate(sum.started, period.timeZone) : "",
        sum ? localDate(sum.ended, period.timeZone) : "",
        (sum?.unpriced ?? 0).toLocaleString(),
        fmtTool(detail?.toolMs ?? 0),
        fmtTool(detail?.questionMs ?? 0),
        (detail?.compactions ?? 0).toLocaleString(),
      ].join("\t")
    }),
  ]
  if (view.excludedTemp > 0) {
    lines.push(
      "",
      `Excluded: ${view.excludedTemp.toLocaleString()} ${view.excludedTemp === 1 ? "session" : "sessions"} of this tree ran in system temp directories (--include-temp counts them)`,
    )
  }
  if (truncated) {
    lines.push(
      "",
      `Note: Showing ${shown.length} of ${view.members.length} sessions. Use --limit to see more.`,
    )
  }
  lines.push(
    "",
    `Unpriced requests ${totals.unpriced.toLocaleString()} · Tool time ${fmtTool(totals.toolMs)} · Question wait ${fmtTool(totals.questionMs)}`,
    `Compactions ${compaction.count.toLocaleString()}: ${compactionCostText(compaction.recordedUsd, compaction.count)} recorded, outside the totals`,
    "",
    `Wall time ${elapsed(wall.wallMs)}: busy ${elapsed(wall.busyMs)} (model ${elapsed(wall.modelMs)}, tool ${elapsed(wall.toolBusyMs)}) · waiting on the user ${elapsed(wall.waitingUserMs)} · idle ${elapsed(wall.idleMs)}`,
    `Waiting inside busy time: sleep, watch or poll calls ${elapsed(wall.waitingMs)}; calls that may wait, up to ${elapsed(wall.mixedWaitMs)} (not told apart from work)`,
    ...(r.estimate ? [`API-price estimate for the tree: ${estimateText(r.estimate)}`] : []),
    ...(priceNote === undefined ? [] : [priceNote]),
    "",
    "Agent by model",
    [
      "Agent",
      "Model",
      "Requests",
      "Tokens",
      "Mean prompt",
      "Peak prompt",
      ...(rowPrices ? ["API-price estimate"] : []),
    ].join("\t"),
    ...rollup.agentModels.map((row) =>
      [
        row.agent,
        row.model,
        row.requests.toLocaleString(),
        row.tokens.toLocaleString(),
        row.meanPrompt.toLocaleString(),
        row.peakPrompt.toLocaleString(),
        ...(rowPrices ? [estimateText(rowPrices.get(rowKeyOf(row.agent, row.model)))] : []),
      ].join("\t"),
    ),
    "",
    "Delegations by agent (a resume ran a child session an earlier call had started)",
    ["Agent", "Delegations", "Resumes"].join("\t"),
    ...rollup.delegations.map((row) =>
      [row.agent, row.delegations.toLocaleString(), row.resumes.toLocaleString()].join("\t"),
    ),
  )
  return { stdout: `${lines.join("\n")}\n`, exitCode: 0 }
}
