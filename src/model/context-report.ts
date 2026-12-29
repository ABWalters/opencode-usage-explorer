import { TOKENS_PER_CHAR } from "./tools/estimate.ts"
/**
 * The starting context of each session: what the first request of a session carries before the
 * model has done anything. The prompt size is measured; the parts are estimated from the
 * instruction records OpenCode keeps per session. Pure: the reader decodes the database.
 */

export type SkillEntry = { id: string; name: string; description: string }

/** One session whose first counted request falls in the period, as the reader found it. */
export type ContextSession = {
  id: string
  /** The parent session, or null for a main session. */
  parent: string | null
  /** The agent named on the first request's message, or "" when it names none. */
  agent: string
  /** The provider of the first request's model, or "" when it names none. */
  provider: string
  /** The directory the session ran in. The command leaves out system temp directories. */
  directory: string
  /** When its first counted request was made (ms). */
  firstAt: number
  /** Input + cache read + cache write of the first request: the measured starting context. */
  measured: number
  /**
   * Characters of the first user message: its text, and the text of each skill the user invoked
   * by name in it. Both are part of the message the model reads first.
   */
  firstMessageChars: number
  /** The session has a compaction, so its instruction record covers a later epoch. */
  compacted: boolean
  /** The session has an instruction record at all. */
  record: boolean
  /** The skill list of the first epoch, or null when the record has none. */
  skills: Array<SkillEntry> | null
  /** Characters of each other instruction key's text, first epoch only. */
  partChars: Record<string, number>
}

/**
 * One use of a skill in the period: a completed `skill` tool call (`invoked` false), or a skill the
 * user named in a message (`invoked` true). Uses come from any session in the period, not only the
 * session set.
 */
export type SkillUse = { skill: string; invoked: boolean }

/**
 * Tokens per character of prompt text, for a provider with no measured ratio of its own. It is the
 * ratio `drivers` uses for tool results, fitted on tool-result growth. The common rule of thumb for
 * English prose, 0.25, was never measured here, so it is not the default.
 */
const PROMPT_TOKENS_PER_CHAR = TOKENS_PER_CHAR

/**
 * Tokens per character of prompt text by provider, where a ratio was measured. The measurement
 * regresses each session's measured prompt on the characters of each estimated part, within each
 * agent, so an agent's base prompt does not count as skill text. Providers not listed use
 * `PROMPT_TOKENS_PER_CHAR`, and the report says which ratio each provider used. Tokenizers differ
 * between providers, so one ratio cannot fit them all: the 0.41 default over-counts prompt text
 * from some providers, and their estimates are scaled down (see `estimateOf`).
 */
const PROMPT_TOKENS_PER_CHAR_BY_PROVIDER: Readonly<Record<string, number>> = {
  anthropic: 0.41,
  openai: 0.25,
}

/** The ratio for one session: the `--ratio` override when given, else its provider's ratio. */
function ratioOf(session: Pick<ContextSession, "provider">, override?: number): number {
  return override ?? PROMPT_TOKENS_PER_CHAR_BY_PROVIDER[session.provider] ?? PROMPT_TOKENS_PER_CHAR
}

/** What OpenCode's guidance renders when no skill is available. */
const NO_SKILLS = "No skills are currently available."

/** A skill entry as OpenCode's guidance renders it: five lines, indented two and four spaces. */
function renderSkillEntry(skill: SkillEntry): Array<string> {
  return [
    "  <skill>",
    `    <id>${skill.id}</id>`,
    `    <name>${skill.name}</name>`,
    `    <description>${skill.description}</description>`,
    "  </skill>",
  ]
}

/** The whole skill list as OpenCode's guidance renders it, joined by newlines. */
function renderSkillList(skills: Array<SkillEntry>): string {
  if (skills.length === 0) {
    return NO_SKILLS
  }
  return ["<available_skills>", ...skills.flatMap(renderSkillEntry), "</available_skills>"].join(
    "\n",
  )
}

const tokensOf = (chars: number, ratio: number) => Math.round(ratio * Math.max(0, chars))

type Estimate = {
  skillTokens: number
  instructionTokens: number
  userTokens: number
  restTokens: number
  listTokens: number
  /** The estimated parts were scaled down to fit the measured prompt (see `estimateOf`). */
  scaled: boolean
}

/**
 * The estimated parts of one session, or null when its first epoch is not known. The parts never
 * add up to more than the measured prompt: when the ratio over-counts this text, they are scaled
 * down to fit, and `scaled` is set. So the rest is never negative.
 */
function estimateOf(session: ContextSession, override?: number): Estimate | null {
  if (session.compacted) {
    return null
  }
  const ratio = ratioOf(session, override)
  const list = session.skills ? tokensOf(renderSkillList(session.skills).length, ratio) : 0
  const instructionChars = Object.values(session.partChars).reduce((sum, chars) => sum + chars, 0)
  const instruction = tokensOf(instructionChars, ratio)
  const user = tokensOf(session.firstMessageChars, ratio)
  const total = list + instruction + user
  const fit = total > session.measured && total > 0 ? session.measured / total : 1
  // Flooring keeps the scaled parts at or below the measured prompt, so the rest stays >= 0.
  const listTokens = Math.floor(list * fit)
  const instructionTokens = Math.floor(instruction * fit)
  const userTokens = Math.floor(user * fit)
  return {
    skillTokens: listTokens,
    instructionTokens,
    userTokens,
    restTokens: session.measured - listTokens - instructionTokens - userTokens,
    listTokens,
    scaled: fit < 1,
  }
}

/** The median of a list, or null when it is empty. */
function median(values: Array<number>): number | null {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const high = sorted[mid] ?? 0
  return sorted.length % 2 === 1 ? high : ((sorted[mid - 1] ?? 0) + high) / 2
}

type Coverage = {
  /** Sessions in the group. */
  sessions: number
  /** Sessions whose first epoch is known, so the estimates cover them. */
  estimated: number
  /** Sessions with a compaction, left out of the estimates. */
  compacted: number
  /** Sessions with no instruction record; their skill list counts as 0. */
  noRecord: number
  /** Estimated sessions whose record has no skill list; their skill list counts as 0. */
  withoutSkillList: number
  /** Estimated sessions whose estimated parts were scaled down to the measured prompt. */
  scaled: number
}

/**
 * A group of sessions. `scope` is `all`, `main`, `subagent` or `agent`; `agent` names the agent
 * for an `agent` group and is null otherwise. The two fields are kept apart, so no agent name can
 * collide with another group.
 */
export type GroupSummary = {
  scope: "all" | "main" | "subagent" | "agent"
  agent: string | null
  coverage: Coverage
  /** Median measured starting tokens over every session in the group. */
  measured: number | null
  /** Medians over the estimated sessions. */
  skillTokens: number | null
  /** Median over estimated sessions of skill tokens / measured starting tokens. */
  skillShare: number | null
  instructionTokens: number | null
  userTokens: number | null
  restTokens: number | null
}

function coverageOf(sessions: Array<ContextSession>, override?: number): Coverage {
  const estimated = sessions.filter((s) => !s.compacted)
  return {
    sessions: sessions.length,
    estimated: estimated.length,
    compacted: sessions.length - estimated.length,
    noRecord: sessions.filter((s) => !s.record).length,
    withoutSkillList: estimated.filter((s) => s.skills === null).length,
    scaled: estimated.filter((s) => estimateOf(s, override)?.scaled === true).length,
  }
}

function summaryOf(
  scope: GroupSummary["scope"],
  agent: string | null,
  sessions: Array<ContextSession>,
  override?: number,
): GroupSummary {
  const estimates = sessions.flatMap((s) => {
    const estimate = estimateOf(s, override)
    return estimate ? [{ estimate, measured: s.measured }] : []
  })
  const pick = (field: Exclude<keyof Estimate, "scaled">) =>
    median(estimates.map((e) => e.estimate[field]))
  return {
    scope,
    agent,
    coverage: coverageOf(sessions, override),
    measured: median(sessions.map((s) => s.measured)),
    skillTokens: pick("skillTokens"),
    skillShare: median(
      estimates.map((e) => (e.measured > 0 ? e.estimate.skillTokens / e.measured : 0)),
    ),
    instructionTokens: pick("instructionTokens"),
    userTokens: pick("userTokens"),
    restTokens: pick("restTokens"),
  }
}

/**
 * Rows for all sessions, main, subagent, then one row per agent name. Agent rows are ordered by
 * session count, then name. Sessions are never dropped: each row states its coverage.
 */
function summarizeGroups(sessions: Array<ContextSession>, override?: number): Array<GroupSummary> {
  const byAgent = new Map<string, Array<ContextSession>>()
  for (const session of sessions) {
    byAgent.set(session.agent, [...(byAgent.get(session.agent) ?? []), session])
  }
  const agents = [...byAgent.entries()].sort(
    ([nameA, a], [nameB, b]) => b.length - a.length || nameA.localeCompare(nameB),
  )
  return [
    summaryOf("all", null, sessions, override),
    summaryOf(
      "main",
      null,
      sessions.filter((s) => s.parent === null),
      override,
    ),
    summaryOf(
      "subagent",
      null,
      sessions.filter((s) => s.parent !== null),
      override,
    ),
    ...agents.map(([name, group]) => summaryOf("agent", name, group, override)),
  ]
}

export type SkillRow = {
  id: string
  /** Median tokens of this skill's entry over the estimated sessions that advertised it. */
  tokensPerSession: number | null
  /** Estimated sessions whose list advertised the skill. */
  advertised: number
  /**
   * Entry tokens summed once per advertising session (not per request): what the list cost in the
   * period.
   */
  summedListTokens: number
  /** Median over advertising sessions of entry tokens / that session's list tokens. */
  shareOfList: number | null
  /** Completed `skill` tool calls for it in the period. */
  completedCalls: number
  /** Times the user named it in a message in the period. */
  userInvocations: number
}

export type ContextReport = {
  groups: Array<GroupSummary>
  /** Every skill that was advertised or used, most expensive first. */
  skills: Array<SkillRow>
  /**
   * Skills advertised in the period and never used in it: no completed call and no user
   * invocation. `summedListTokens` sums their list entries once per advertising session.
   */
  neverUsed: {
    count: number
    summedListTokens: number
    shareOfList: number | null
    /** Median over estimated sessions of the never-used skills' tokens in that session's list. */
    perSession: number | null
  }
  /** Estimated list tokens summed once per estimated session. */
  sessionListTokens: number
  /**
   * The tokens-per-character ratio for providers with no measured ratio, or the `--ratio` override
   * when one was given.
   */
  ratio: number
  /**
   * The ratio each provider in the session set used, by provider name. Empty when `--ratio`
   * overrode every provider.
   */
  providerRatios: Record<string, number>
}

/**
 * The report over the sessions and uses of one period. The session set gives the advertised lists
 * and the per-session figures. Uses count from every session given, and a skill used but never
 * advertised shows with no per-session cost. `override` is the `--ratio` value, applied to every
 * provider; without it each session uses its provider's ratio.
 */
export function buildContextReport(
  sessions: Array<ContextSession>,
  uses: Array<SkillUse>,
  override?: number,
): ContextReport {
  const calls = new Map<string, number>()
  const invokes = new Map<string, number>()
  for (const use of uses) {
    const count = use.invoked ? invokes : calls
    count.set(use.skill, (count.get(use.skill) ?? 0) + 1)
  }

  const perSkill = new Map<string, Array<{ tokens: number; share: number }>>()
  let sessionListTokens = 0
  for (const session of sessions) {
    const estimate = estimateOf(session, override)
    if (!estimate || !session.skills) {
      continue
    }
    const ratio = ratioOf(session, override)
    sessionListTokens += estimate.listTokens
    for (const skill of session.skills) {
      const tokens = tokensOf(renderSkillEntry(skill).join("\n").length, ratio)
      const share = estimate.listTokens > 0 ? tokens / estimate.listTokens : 0
      perSkill.set(skill.id, [...(perSkill.get(skill.id) ?? []), { tokens, share }])
    }
  }

  const ids = new Set([...perSkill.keys(), ...calls.keys(), ...invokes.keys()])
  const skills = [...ids].map((id): SkillRow => {
    const advertising = perSkill.get(id) ?? []
    return {
      id,
      tokensPerSession: median(advertising.map((a) => a.tokens)),
      advertised: advertising.length,
      summedListTokens: advertising.reduce((sum, a) => sum + a.tokens, 0),
      shareOfList: median(advertising.map((a) => a.share)),
      completedCalls: calls.get(id) ?? 0,
      userInvocations: invokes.get(id) ?? 0,
    }
  })
  skills.sort((a, b) => b.summedListTokens - a.summedListTokens || a.id.localeCompare(b.id))

  const unused = skills.filter(
    (s) => s.advertised > 0 && s.completedCalls === 0 && s.userInvocations === 0,
  )
  const unusedIds = new Set(unused.map((s) => s.id))
  const unusedTokens = unused.reduce((sum, s) => sum + s.summedListTokens, 0)
  return {
    groups: summarizeGroups(sessions, override),
    skills,
    neverUsed: {
      count: unused.length,
      summedListTokens: unusedTokens,
      shareOfList: sessionListTokens > 0 ? unusedTokens / sessionListTokens : null,
      perSession: unusedPerSession(sessions, unusedIds, override),
    },
    sessionListTokens,
    ratio: override ?? PROMPT_TOKENS_PER_CHAR,
    providerRatios: override === undefined ? providerRatiosOf(sessions) : {},
  }
}

/** The ratio each provider in the sessions uses, by provider name. */
function providerRatiosOf(sessions: Array<ContextSession>): Record<string, number> {
  return Object.fromEntries(
    sessions.map((s) => [s.provider, ratioOf(s)] as const).sort(([a], [b]) => (a < b ? -1 : 1)),
  )
}

/**
 * The median, over estimated sessions, of the never-used skills' entry tokens in one session's
 * list. A session with none of them counts as 0, so the figure is what a typical session pays.
 */
function unusedPerSession(
  sessions: Array<ContextSession>,
  unusedIds: Set<string>,
  override?: number,
): number | null {
  const perSession = sessions.flatMap((session) => {
    if (estimateOf(session, override) === null) {
      return []
    }
    const ratio = ratioOf(session, override)
    const entries = session.skills ?? []
    const tokens = entries
      .filter((skill) => unusedIds.has(skill.id))
      .reduce((sum, skill) => sum + tokensOf(renderSkillEntry(skill).join("\n").length, ratio), 0)
    return [tokens]
  })
  return median(perSession)
}

/**
 * Whether a session's directory is one of the temp roots or lies under one. Both are compared with
 * `/` as the separator, so Windows paths match too; `caseInsensitive` is for Windows drive letters.
 */
export function isUnderTempRoot(
  directory: string,
  roots: ReadonlyArray<string>,
  caseInsensitive = false,
): boolean {
  const normal = (path: string) => {
    const slashed = path.replaceAll("\\", "/").replace(/\/+$/, "")
    return caseInsensitive ? slashed.toLowerCase() : slashed
  }
  const dir = normal(directory)
  return roots.some((root) => {
    const base = normal(root)
    return base !== "" && (dir === base || dir.startsWith(`${base}/`))
  })
}
