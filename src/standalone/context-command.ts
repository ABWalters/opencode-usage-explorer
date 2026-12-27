import { tmpdir } from "node:os"
import { resolveConfig } from "../server/options.ts"
import { databaseOption } from "./database-option.ts"
import { resolvePeriod } from "./period.ts"
import type { ResolvedPeriod } from "./period.ts"
import { parseContextArgs } from "./store-args.ts"
import { openSource } from "../server/db/store/sync.ts"
import { assertContextSupported } from "../server/db/probe.ts"
import { readContextSessions, readSkillLoads } from "../server/db/readers/context.ts"
import { buildContextReport } from "../model/context-report.ts"
import type { ContextReport, GroupSummary, SkillRow } from "../model/context-report.ts"

const CONTEXT_SCHEMA_VERSION = 1

/**
 * The longest period, in days. The context report reads the database directly, as `cache` does, so
 * it allows 90 days; `usage` and the plugin keep their 30-day limit.
 */
const CONTEXT_MAX_DAYS = 90

/** System temp roots. Sessions run there are eval and scratch runs, not the user's work. */
const TEMP_ROOTS = ["/tmp", "/var/tmp", tmpdir()].map((root) => root.replace(/\/+$/, ""))

function isTempDirectory(directory: string): boolean {
  return TEMP_ROOTS.some((root) => directory === root || directory.startsWith(`${root}/`))
}

const percent = (value: number | null) => (value === null ? "–" : `${(value * 100).toFixed(1)}%`)
const tokens = (value: number | null) => (value === null ? "–" : Math.round(value).toLocaleString())

/**
 * The starting-context report for one period: what the first request of each session carries.
 * It reads the database once inside a read transaction, so the sessions, the records and the
 * loads come from the same snapshot. Sessions in system temp directories are left out unless
 * `--include-temp` is given, and the count of those left out is always reported.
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
  const config = resolveConfig({ database: databaseOption(parsed.database) })
  const db = openSource(config.path)
  try {
    assertContextSupported(db)
    const range = { from: period.from, to: period.to }
    db.run("BEGIN")
    try {
      const { sessions: found, unmeasured, forked } = readContextSessions(db, range)
      const kept = parsed.includeTemp ? found : found.filter((s) => !isTempDirectory(s.directory))
      const excluded = { temporaryDirectory: found.length - kept.length, unmeasured, forked }
      const loads = readSkillLoads(db, range).filter(
        (load) => parsed.includeTemp || !isTempDirectory(load.directory),
      )
      const report = buildContextReport(kept, loads, parsed.ratio)
      const shown = report.skills.slice(0, parsed.limit)
      const view = { period, report, shown, excluded, includeTemp: parsed.includeTemp }
      return {
        stdout: parsed.json ? `${JSON.stringify(jsonView(view))}\n` : textView(view),
        exitCode: 0,
      }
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
      measured: "input + cache read + cache write of the first counted request",
      estimated: "skill list, other instruction keys and first user message, at tokensPerChar",
    },
    includeTemp,
    excluded,
    groups: report.groups,
    skills: {
      total: report.skills.length,
      shown: shown.length,
      rows: shown,
    },
    neverLoaded: report.neverLoaded,
    sessionListTokens: report.sessionListTokens,
  }
}

function groupLine(group: GroupSummary, name: string): string {
  return [
    name,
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

function groupName(key: string): string {
  switch (key) {
    case "all":
      return "All sessions"
    case "main":
      return "Main"
    case "subagent":
      return "Subagent"
    default:
      return key === "" ? "(no agent)" : key
  }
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
      `${excluded.unmeasured.toLocaleString()} sessions had a first request with no prompt tokens, so no measured start; they are left out.`,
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
  return notes
}

function textView(view: View): string {
  const { period, report, shown } = view
  const all = report.groups[0]?.coverage.sessions ?? 0
  const lines = [
    `Starting context · ${period.fromDate} – ${period.toDate} · ${period.timeZone} · ${all.toLocaleString()} sessions`,
    "Measured: the prompt of each session's first request (input + cache read + cache write).",
    `Estimated: the other parts, from the instruction records at ${report.ratio} tokens per character (--ratio).`,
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
    ...report.groups.map((group) => groupLine(group, groupName(group.key))),
  ]
  lines.push(
    "",
    "Skills by estimated list cost over the period (tokens summed once per session, not per request)",
    [
      "Skill",
      "Tokens per session (median)",
      "Advertised",
      "Tokens summed per session",
      "Share of list",
      "Completed loads",
      "Invoked by user",
    ].join("\t"),
    ...shown.map((skill) =>
      [
        skill.id,
        tokens(skill.tokensPerSession),
        skill.advertised.toLocaleString(),
        tokens(skill.sessionTokens),
        percent(skill.shareOfList),
        skill.loads.toLocaleString(),
        skill.invoked.toLocaleString(),
      ].join("\t"),
    ),
  )
  if (shown.length < report.skills.length) {
    lines.push(
      `Showing ${shown.length} of ${report.skills.length} skills. Use --limit to see more.`,
    )
  }
  const never = report.neverLoaded
  lines.push(
    "",
    `Never loaded or invoked: ${never.count.toLocaleString()} advertised skills · ${tokens(never.perSession)} tokens per session (median) · ${tokens(never.sessionTokens)} tokens summed once per session over the period (${percent(never.shareOfList)} of session list tokens).`,
  )
  for (const note of notesFor(view)) {
    lines.push(`Note: ${note}`)
  }
  return `${lines.join("\n")}\n`
}
