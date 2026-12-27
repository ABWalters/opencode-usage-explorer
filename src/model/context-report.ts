/**
 * The starting context of each session: what the first request of a session carries before the
 * model has done anything. The prompt size is measured; the parts are estimated from the
 * instruction records OpenCode keeps per session. Pure: the reader decodes the database.
 */

export type SkillEntry = { id: string; name: string; description: string }

/** One session that made a counted request in the period, as the reader found it. */
export type ContextSession = {
  id: string
  /** The parent session, or null for a main session. */
  parent: string | null
  agent: string
  /** The directory the session ran in. The command leaves out system temp directories. */
  directory: string
  /** When its first counted request was made (ms). */
  firstAt: number
  /** Input + cache read + cache write of the first request: the measured starting context. */
  measured: number
  /** Characters of the session's first user message. */
  userChars: number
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
 * One load of a skill in the period: a completed `skill` tool call, or a skill the user invoked by
 * name. Loads come from any session in the period, not only the session set.
 */
export type SkillLoad = { skill: string; invoked: boolean }

/**
 * Tokens per character of prompt text. Conventional English prose is about 0.25. The repo's 0.41
 * (`TOKENS_PER_CHAR` in tools/estimate.ts) is fitted on tool-result growth, so it is not used for
 * prompt text. This is a stated default, not a fitted value; `--ratio` exists to test it.
 */
export const PROMPT_TOKENS_PER_CHAR = 0.25

/** The skill entry as the prompt renders it, with its tags. */
function renderSkillEntry(skill: SkillEntry): string {
  return `<skill>\n<id>${skill.id}</id>\n<name>${skill.name}</name>\n<description>${skill.description}</description>\n</skill>`
}

/** The whole skill list as the prompt renders it. */
function renderSkillList(skills: Array<SkillEntry>): string {
  return `<available_skills>\n${skills.map(renderSkillEntry).join("\n")}\n</available_skills>`
}

const tokensOf = (chars: number, ratio: number) => Math.round(ratio * Math.max(0, chars))

type Estimate = {
  skillTokens: number
  instructionTokens: number
  userTokens: number
  restTokens: number
  listTokens: number
}

/** The estimated parts of one session, or null when its first epoch is not known. */
function estimateOf(session: ContextSession, ratio: number): Estimate | null {
  if (session.compacted) {
    return null
  }
  const listTokens = session.skills ? tokensOf(renderSkillList(session.skills).length, ratio) : 0
  const instructionChars = Object.values(session.partChars).reduce((sum, chars) => sum + chars, 0)
  const instructionTokens = tokensOf(instructionChars, ratio)
  const userTokens = tokensOf(session.userChars, ratio)
  return {
    skillTokens: listTokens,
    instructionTokens,
    userTokens,
    restTokens: session.measured - listTokens - instructionTokens - userTokens,
    listTokens,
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
}

export type GroupSummary = {
  key: string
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

const GROUP_ALL = "all"
const GROUP_MAIN = "main"
const GROUP_SUBAGENT = "subagent"

function coverageOf(sessions: Array<ContextSession>): Coverage {
  const estimated = sessions.filter((s) => !s.compacted)
  return {
    sessions: sessions.length,
    estimated: estimated.length,
    compacted: sessions.length - estimated.length,
    noRecord: sessions.filter((s) => !s.record).length,
    withoutSkillList: estimated.filter((s) => s.skills === null).length,
  }
}

function summaryOf(key: string, sessions: Array<ContextSession>, ratio: number): GroupSummary {
  const estimates = sessions.flatMap((s) => {
    const estimate = estimateOf(s, ratio)
    return estimate ? [{ estimate, measured: s.measured }] : []
  })
  const pick = (field: keyof Estimate) => median(estimates.map((e) => e.estimate[field]))
  return {
    key,
    coverage: coverageOf(sessions),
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
function summarizeGroups(sessions: Array<ContextSession>, ratio: number): Array<GroupSummary> {
  const byAgent = new Map<string, Array<ContextSession>>()
  for (const session of sessions) {
    byAgent.set(session.agent, [...(byAgent.get(session.agent) ?? []), session])
  }
  const agents = [...byAgent.entries()].sort(
    ([nameA, a], [nameB, b]) => b.length - a.length || nameA.localeCompare(nameB),
  )
  return [
    summaryOf(GROUP_ALL, sessions, ratio),
    summaryOf(
      GROUP_MAIN,
      sessions.filter((s) => s.parent === null),
      ratio,
    ),
    summaryOf(
      GROUP_SUBAGENT,
      sessions.filter((s) => s.parent !== null),
      ratio,
    ),
    ...agents.map(([name, group]) => summaryOf(name, group, ratio)),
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
  sessionTokens: number
  /** Median over advertising sessions of entry tokens / that session's list tokens. */
  shareOfList: number | null
  /** Completed `skill` tool calls for it in the period. */
  loads: number
  /** Times the user invoked it by name in the period. */
  invoked: number
}

export type ContextReport = {
  groups: Array<GroupSummary>
  /** Every skill that was advertised or loaded, most expensive first. */
  skills: Array<SkillRow>
  /**
   * Skills advertised in the period and never loaded or invoked in it. `sessionTokens` sums their
   * list entries once per advertising session.
   */
  neverLoaded: {
    count: number
    sessionTokens: number
    shareOfList: number | null
    /** Median over estimated sessions of the never-loaded skills' tokens in that session's list. */
    perSession: number | null
  }
  /** Estimated list tokens summed once per estimated session. */
  sessionListTokens: number
  /** The tokens-per-character ratio the estimates use. */
  ratio: number
}

/**
 * The report over the sessions and loads of one period. The session set gives the advertised lists
 * and the per-session figures. Loads count from every session given, and a skill loaded but never
 * advertised shows with no per-session cost.
 */
export function buildContextReport(
  sessions: Array<ContextSession>,
  loads: Array<SkillLoad>,
  ratio = PROMPT_TOKENS_PER_CHAR,
): ContextReport {
  const calls = new Map<string, number>()
  const invokes = new Map<string, number>()
  for (const load of loads) {
    const count = load.invoked ? invokes : calls
    count.set(load.skill, (count.get(load.skill) ?? 0) + 1)
  }

  const perSkill = new Map<string, Array<{ tokens: number; share: number }>>()
  let sessionListTokens = 0
  for (const session of sessions) {
    const estimate = estimateOf(session, ratio)
    if (!estimate || !session.skills) {
      continue
    }
    sessionListTokens += estimate.listTokens
    for (const skill of session.skills) {
      const tokens = tokensOf(renderSkillEntry(skill).length, ratio)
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
      sessionTokens: advertising.reduce((sum, a) => sum + a.tokens, 0),
      shareOfList: median(advertising.map((a) => a.share)),
      loads: calls.get(id) ?? 0,
      invoked: invokes.get(id) ?? 0,
    }
  })
  skills.sort((a, b) => b.sessionTokens - a.sessionTokens || a.id.localeCompare(b.id))

  const never = skills.filter((s) => s.advertised > 0 && s.loads === 0 && s.invoked === 0)
  const neverIds = new Set(never.map((s) => s.id))
  const neverTokens = never.reduce((sum, s) => sum + s.sessionTokens, 0)
  return {
    groups: summarizeGroups(sessions, ratio),
    skills,
    neverLoaded: {
      count: never.length,
      sessionTokens: neverTokens,
      shareOfList: sessionListTokens > 0 ? neverTokens / sessionListTokens : null,
      perSession: neverPerSession(sessions, neverIds, ratio),
    },
    sessionListTokens,
    ratio,
  }
}

/**
 * The median, over estimated sessions, of the never-loaded skills' entry tokens in one session's
 * list. A session with none of them counts as 0, so the figure is what a typical session pays.
 */
function neverPerSession(
  sessions: Array<ContextSession>,
  neverIds: Set<string>,
  ratio: number,
): number | null {
  const perSession = sessions.flatMap((session) => {
    if (estimateOf(session, ratio) === null) {
      return []
    }
    const entries = session.skills ?? []
    const tokens = entries
      .filter((skill) => neverIds.has(skill.id))
      .reduce((sum, skill) => sum + tokensOf(renderSkillEntry(skill).length, ratio), 0)
    return [tokens]
  })
  return median(perSession)
}
