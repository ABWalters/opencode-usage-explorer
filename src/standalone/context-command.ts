import { resolveConfig } from "../server/options.ts"
import { databaseOption } from "./database-option.ts"
import { resolvePeriod } from "./period.ts"
import type { ResolvedPeriod } from "./period.ts"
import { parseContextArgs } from "./store-args.ts"
import { openSource } from "../server/db/store/sync.ts"
import { assertContextSupported } from "../server/db/probe.ts"
import { readContextSessions, readSkillUses } from "../server/db/readers/context.ts"
import { buildContextReport } from "../model/context-report.ts"
import { isTempDirectory } from "../model/temp-dirs.ts"
import type { ContextReport, GroupSummary, SkillRow } from "../model/context-report.ts"
import { compareBlock } from "../model/compare.ts"
import { resolveComparison } from "./compare-period.ts"
import { compareLines } from "./compare-text.ts"
import { compareView } from "./compare-view.ts"
import { contextSpecs, groupName } from "./context-compare.ts"

const CONTEXT_SCHEMA_VERSION = 1

/**
 * The longest period, in days. The context report reads the database directly, as `cache` does, so
 * it allows 90 days; `usage` and the plugin keep their 30-day limit.
 */
const CONTEXT_MAX_DAYS = 90

const percent = (value: number | null) => (value === null ? "–" : `${(value * 100).toFixed(1)}%`)
const tokens = (value: number | null) => (value === null ? "–" : Math.round(value).toLocaleString())

/**
 * The starting-context report for one period: what the first request of each session carries.
 * It reads the database once inside a read transaction, so the sessions and the skill uses come
 * from the same snapshot. Sessions in system temp directories are left out unless
 * `--include-temp` is given, and the count of those left out is always reported.
 * With `--vs`, the comparison period is read in the same transaction.
 */
export async function executeContext(
  args: Array<string>,
  now = Date.now(),
): Promise<{ stdout: string; exitCode: number }> {
  const parsed = parseContextArgs(args)
  const period = resolvePeriod(
    {
      last: parsed.last,
      thisWeek: parsed.thisWeek,
      from: parsed.from,
      to: parsed.to,
      tz: parsed.tz,
    },
    now,
    CONTEXT_MAX_DAYS,
  )
  const comparison =
    parsed.vs === undefined
      ? undefined
      : resolveComparison(period, parsed.vs, CONTEXT_MAX_DAYS, now)
  const config = resolveConfig({ database: databaseOption(parsed.database) })
  const db = openSource(config.path)
  try {
    assertContextSupported(db)
    db.run("BEGIN")
    try {
      const a = readView(db, period, parsed)
      const b = comparison === undefined ? undefined : readView(db, comparison.b, parsed)
      if (comparison === undefined || b === undefined) {
        return {
          stdout: parsed.json ? `${JSON.stringify(jsonView(a))}\n` : textView(a),
          exitCode: 0,
        }
      }
      const compared = compareView(comparison, contextSpecs, a.report, b.report)
      const notes = [
        ...notesFor(a).map((note) => `A: ${note}`),
        ...notesFor(b).map((note) => `B: ${note}`),
      ]
      if (parsed.json) {
        const json = {
          ...jsonView(a),
          compare: compareBlock(compared.head, compared.sections, notes),
        }
        return { stdout: `${JSON.stringify(json)}\n`, exitCode: 0 }
      }
      const lines = compareLines({
        heading: ["Starting context"],
        head: compared.head,
        parts: compared.parts,
        limit: parsed.limit,
        notes,
      })
      return { stdout: `${lines.join("\n")}\n`, exitCode: 0 }
    } finally {
      db.run("COMMIT")
    }
  } finally {
    db.close()
  }
}

type View = {
  period: ResolvedPeriod
  report: ContextReport
  shown: Array<SkillRow>
  excluded: { temporaryDirectory: number; unmeasured: number; forked: number }
  includeTemp: boolean
}

/** One period's view, read from an open database inside the caller's transaction. */
function readView(
  db: ReturnType<typeof openSource>,
  period: ResolvedPeriod,
  parsed: ReturnType<typeof parseContextArgs>,
): View {
  const range = { from: period.from, to: period.to }
  const { sessions: found, unmeasured, forked } = readContextSessions(db, range)
  const kept = parsed.includeTemp ? found : found.filter((s) => !isTempDirectory(s.directory))
  const excluded = { temporaryDirectory: found.length - kept.length, unmeasured, forked }
  const uses = readSkillUses(db, range).filter(
    (use) => parsed.includeTemp || !isTempDirectory(use.directory),
  )
  const report = buildContextReport(kept, uses, parsed.ratio)
  return {
    period,
    report,
    shown: report.skills.slice(0, parsed.limit),
    excluded,
    includeTemp: parsed.includeTemp,
  }
}

function jsonView(view: View) {
  const { period, report, shown, excluded, includeTemp } = view
  return {
    schemaVersion: CONTEXT_SCHEMA_VERSION,
    kind: "starting-context",
    period: {
      from: period.fromDate,
      to: period.toDate,
      timeZone: period.timeZone,
      kind: period.kind,
    },
    method: {
      tokensPerChar: report.ratio,
      tokensPerCharByProvider: report.providerRatios,
      measured: "input + cache read + cache write of the first counted request",
      estimated:
        "skill list, other instruction keys and first message (its text and invoked skills' text), at the session's tokensPerCharByProvider entry, or tokensPerChar when its provider has none; --ratio sets both",
    },
    includeTemp,
    excluded,
    groups: report.groups,
    skills: {
      total: report.skills.length,
      shown: shown.length,
      rows: shown,
    },
    neverUsed: report.neverUsed,
    sessionListTokens: report.sessionListTokens,
  }
}

function groupLine(group: GroupSummary): string {
  return [
    groupName(group),
    group.coverage.sessions.toLocaleString(),
    group.coverage.estimated.toLocaleString(),
    tokens(group.measured),
    tokens(group.skillTokens),
    percent(group.skillShare),
    tokens(group.instructionTokens),
    tokens(group.userTokens),
    tokens(group.restTokens),
  ].join("\t")
}

function notesFor(view: View): Array<string> {
  const { report, excluded, includeTemp } = view
  const all = report.groups[0]?.coverage
  const notes: Array<string> = []
  if (excluded.temporaryDirectory > 0 && !includeTemp) {
    notes.push(
      `${excluded.temporaryDirectory.toLocaleString()} sessions in system temp directories were left out; --include-temp counts them.`,
    )
  }
  if (excluded.forked > 0) {
    notes.push(
      `${excluded.forked.toLocaleString()} forked sessions are left out; a fork copies its parent's history, so its first request is not a fresh start.`,
    )
  }
  if (excluded.unmeasured > 0) {
    notes.push(
      `${excluded.unmeasured.toLocaleString()} sessions have no measured start: their first counted message is not a request with usage, such as an interrupted first step. They are left out.`,
    )
  }
  if (!all || all.sessions === 0) {
    notes.push("No sessions made a request in this period.")
    return notes
  }
  if (all.compacted > 0) {
    notes.push(
      `${all.compacted.toLocaleString()} compacted sessions are left out of the estimates; their instruction record covers a later epoch.`,
    )
  }
  if (all.noRecord > 0) {
    notes.push(
      `${all.noRecord.toLocaleString()} sessions have no instruction record; their skill list counts as 0.`,
    )
  }
  if (all.withoutSkillList > 0) {
    notes.push(
      `${all.withoutSkillList.toLocaleString()} estimated sessions have no skill list (including those with no record); it counts as 0.`,
    )
  }
  if (all.scaled > 0) {
    notes.push(
      `${all.scaled.toLocaleString()} estimated sessions had estimated parts larger than the measured prompt (${ratioText(report)}); those parts are scaled down to fit it, so the ratio is too high for their text.`,
    )
  }
  return notes
}

/**
 * The ratio the estimates used, as text: one number under `--ratio`, else each provider's ratio.
 */
function ratioText(report: ContextReport): string {
  const named = Object.entries(report.providerRatios).map(([provider, ratio]) => {
    return `${provider} ${ratio}`
  })
  if (named.length === 0) {
    return `${report.ratio} tokens per character`
  }
  return `tokens per character by provider: ${named.join(", ")}`
}

function textView(view: View): string {
  const { period, report, shown } = view
  const all = report.groups[0]?.coverage.sessions ?? 0
  const lines = [
    `Starting context · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${all.toLocaleString()} sessions`,
    "Measured: the prompt of each session's first request (input + cache read + cache write).",
    `Estimated: the other parts, from the instruction records at ${ratioText(report)}.`,
    "",
    [
      "Scope",
      "Sessions",
      "Estimated",
      "Start (measured)",
      "Skill list (est.)",
      "Skill share (est.)",
      "Instructions (est.)",
      "First message (est.)",
      "Rest (est.)",
    ].join("\t"),
    ...report.groups.map(groupLine),
  ]
  lines.push(
    "",
    "Skills by estimated list cost over the period (list tokens summed once per session, not per request)",
    [
      "Skill",
      "Tokens per session (median)",
      "Advertised",
      "List tokens summed over sessions",
      "Share of list",
      "Completed calls",
      "User invocations",
    ].join("\t"),
    ...shown.map((skill) =>
      [
        skill.id,
        tokens(skill.tokensPerSession),
        skill.advertised.toLocaleString(),
        tokens(skill.summedListTokens),
        percent(skill.shareOfList),
        skill.completedCalls.toLocaleString(),
        skill.userInvocations.toLocaleString(),
      ].join("\t"),
    ),
  )
  if (shown.length < report.skills.length) {
    lines.push(
      `Showing ${shown.length} of ${report.skills.length} skills. Use --limit to see more.`,
    )
  }
  const unused = report.neverUsed
  lines.push(
    "",
    `Never used (no completed call, no user invocation): ${unused.count.toLocaleString()} advertised skills · ${tokens(unused.perSession)} tokens per session (median) · ${tokens(unused.summedListTokens)} list tokens summed over the period (${percent(unused.shareOfList)} of session list tokens).`,
  )
  for (const note of notesFor(view)) {
    lines.push(`Note: ${note}`)
  }
  return `${lines.join("\n")}\n`
}
