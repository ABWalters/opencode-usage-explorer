import type { Values } from "../model/compare.ts"
import type { ContextReport, GroupSummary } from "../model/context-report.ts"
import type { Label } from "./compare-text.ts"
import type { Spec } from "./compare-view.ts"
import { zeros } from "./compare-view.ts"

/** The name of a group in the table: `All sessions`, `Main`, `Subagent`, or the agent's name. */
export function groupName(group: GroupSummary): string {
  switch (group.scope) {
    case "all":
      return "All sessions"
    case "main":
      return "Main"
    case "subagent":
      return "Subagent"
    default:
      return group.agent === null || group.agent === "" ? "(no agent)" : group.agent
  }
}

/** A group's key is its scope, and for an agent group also its agent: the names never collide. */
const groupKey = (group: GroupSummary) =>
  group.scope === "agent" ? `agent:${group.agent ?? ""}` : group.scope

const TOTAL_METRICS = ["sessions", "sessionListTokens", "neverUsedCount", "neverUsedSummed"]
const GROUP_METRICS = [
  "sessions",
  "measured",
  "skillTokens",
  "skillShare",
  "instructionTokens",
  "userTokens",
  "restTokens",
]
const SKILL_METRICS = [
  "advertised",
  "tokensPerSession",
  "summedListTokens",
  "shareOfList",
  "completedCalls",
  "userInvocations",
]

/** A group with no sessions has no medians, so its missing side is null, not 0. */
const GROUP_EMPTY: Values = {
  sessions: 0,
  measured: null,
  skillTokens: null,
  skillShare: null,
  instructionTokens: null,
  userTokens: null,
  restTokens: null,
}
const SKILL_EMPTY: Values = {
  advertised: 0,
  tokensPerSession: null,
  summedListTokens: 0,
  shareOfList: null,
  completedCalls: 0,
  userInvocations: 0,
}

const LABEL = {
  sessions: { id: "sessions", label: "Sessions", kind: "count" },
  measured: { id: "measured", label: "Start (measured)", kind: "count" },
  skillShare: { id: "skillShare", label: "Skill share (est.)", kind: "share" },
  summedListTokens: { id: "summedListTokens", label: "List tokens summed", kind: "count" },
  completedCalls: { id: "completedCalls", label: "Completed calls", kind: "count" },
  sessionListTokens: { id: "sessionListTokens", label: "Session list tokens", kind: "count" },
  neverUsedCount: { id: "neverUsedCount", label: "Never used", kind: "count" },
  neverUsedSummed: { id: "neverUsedSummed", label: "Never used tokens", kind: "count" },
} satisfies Record<string, Label>

/**
 * The starting-context tables a comparison shows: the totals, the scope groups and the skills. A
 * skill in one period only counts 0 in the other, and its median is missing.
 */
export const contextSpecs: Array<Spec<ContextReport>> = [
  {
    id: "totals",
    title: "Totals",
    nameHead: "",
    layout: "measures",
    sortBy: "report",
    metrics: TOTAL_METRICS,
    labels: [LABEL.sessions, LABEL.sessionListTokens, LABEL.neverUsedCount, LABEL.neverUsedSummed],
    empty: zeros(TOTAL_METRICS),
    sources: (report) => [
      {
        key: "all",
        name: "All sessions",
        values: {
          sessions: report.groups[0]?.coverage.sessions ?? 0,
          sessionListTokens: report.sessionListTokens,
          neverUsedCount: report.neverUsed.count,
          neverUsedSummed: report.neverUsed.summedListTokens,
        },
      },
    ],
  },
  {
    id: "groups",
    title: "Starting context by scope",
    nameHead: "Scope",
    layout: "rows",
    // The report lists the scopes in a fixed order, then the agents.
    sortBy: "report",
    metrics: GROUP_METRICS,
    labels: [LABEL.measured, LABEL.skillShare],
    empty: GROUP_EMPTY,
    sources: (report) =>
      report.groups.map((group) => ({
        key: groupKey(group),
        name: groupName(group),
        values: {
          sessions: group.coverage.sessions,
          measured: group.measured,
          skillTokens: group.skillTokens,
          skillShare: group.skillShare,
          instructionTokens: group.instructionTokens,
          userTokens: group.userTokens,
          restTokens: group.restTokens,
        },
      })),
  },
  {
    id: "skills",
    title: "Skills by estimated list cost over the period",
    nameHead: "Skill",
    layout: "rows",
    // The report orders skills by list tokens summed over the period, largest first.
    sortBy: "summedListTokens",
    metrics: SKILL_METRICS,
    labels: [LABEL.summedListTokens, LABEL.completedCalls],
    empty: SKILL_EMPTY,
    sources: (report) =>
      report.skills.map((skill) => ({
        key: skill.id,
        name: skill.id,
        values: {
          advertised: skill.advertised,
          tokensPerSession: skill.tokensPerSession,
          summedListTokens: skill.summedListTokens,
          shareOfList: skill.shareOfList,
          completedCalls: skill.completedCalls,
          userInvocations: skill.userInvocations,
        },
      })),
  },
]
