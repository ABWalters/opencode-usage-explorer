import { describe, expect, test } from "bun:test"
import { buildContextReport, isUnderTempRoot } from "../src/model/context-report.ts"
import type { ContextSession, SkillEntry } from "../src/model/context-report.ts"

/** A skill with invented text; equal lengths keep the expected totals easy to read. */
const skill = (id: string): SkillEntry => ({
  id,
  name: id,
  description: `Synthetic description for ${id} that is the same length for every skill here.`,
})

/** A main session by default: an estimated one with a skill list and a measured start. */
function session(overrides: Partial<ContextSession> & { id: string }): ContextSession {
  return {
    parent: null,
    agent: "build",
    provider: "anthropic",
    directory: "/work/synthetic-repo",
    firstAt: 0,
    measured: 10_000,
    firstMessageChars: 0,
    compacted: false,
    record: true,
    skills: [],
    partChars: {},
    ...overrides,
  }
}

type Report = ReturnType<typeof buildContextReport>

/** The group with this scope and agent (null for the scope rows). */
const groupOf = (report: Report, scope: string, agent: string | null = null) => {
  const group = report.groups.find((g) => g.scope === scope && g.agent === agent)
  if (!group) {
    throw new Error(`no group ${scope} ${agent ?? ""}`)
  }
  return group
}

const skillOf = (report: Report, id: string) => {
  const row = report.skills.find((s) => s.id === id)
  if (!row) {
    throw new Error(`no skill ${id}`)
  }
  return row
}

describe("starting context report", () => {
  // covers: context.compaction
  test("sessions with a compaction keep their measured start but leave the estimates", () => {
    const report = buildContextReport(
      [
        session({ id: "a", measured: 1000, skills: [skill("alpha")] }),
        session({ id: "b", measured: 3000, compacted: true, skills: [skill("beta")] }),
      ],
      [],
    )
    const all = groupOf(report, "all")
    expect(all.measured).toBe(2000)
    expect(all.coverage).toMatchObject({ sessions: 2, estimated: 1, compacted: 1 })
    expect(report.skills.map((s) => s.id)).toEqual(["alpha"])
  })

  // covers: context.coverage
  test("a session with no skill list counts as zero and is visible in coverage", () => {
    const report = buildContextReport(
      [
        session({ id: "a", skills: [skill("alpha")] }),
        session({ id: "b", record: false, skills: null }),
        session({ id: "c", record: true, skills: null }),
      ],
      [],
    )
    const all = groupOf(report, "all")
    expect(all.coverage).toMatchObject({
      sessions: 3,
      estimated: 3,
      noRecord: 1,
      withoutSkillList: 2,
    })
    expect(all.skillTokens).toBe(0)
    expect(all.skillShare).toBe(0)
  })

  // covers: context.groups
  test("rows cover all sessions, main, subagent and then each agent by session count", () => {
    const report = buildContextReport(
      [
        session({ id: "m1", agent: "build" }),
        session({ id: "m2", agent: "plan" }),
        session({ id: "s1", parent: "m1", agent: "explore" }),
        session({ id: "s2", parent: "m1", agent: "explore" }),
      ],
      [],
    )
    expect(report.groups.map((g) => [g.scope, g.agent])).toEqual([
      ["all", null],
      ["main", null],
      ["subagent", null],
      ["agent", "explore"],
      ["agent", "build"],
      ["agent", "plan"],
    ])
    expect(groupOf(report, "main").coverage.sessions).toBe(2)
    expect(groupOf(report, "subagent").coverage.sessions).toBe(2)
  })

  // covers: context.groups
  test("an agent named like a scope gets its own row and does not replace the scope row", () => {
    const report = buildContextReport(
      [
        session({ id: "a", agent: "main" }),
        session({ id: "b", agent: "all" }),
        session({ id: "c", agent: "subagent", parent: "a" }),
      ],
      [],
    )
    expect(groupOf(report, "main").coverage.sessions).toBe(2)
    expect(groupOf(report, "agent", "main").coverage.sessions).toBe(1)
    expect(groupOf(report, "agent", "all").coverage.sessions).toBe(1)
    expect(groupOf(report, "agent", "subagent").coverage.sessions).toBe(1)
    expect(report.groups).toHaveLength(6)
  })

  // covers: context.skills
  test("a skill advertised but never used in the period is counted as never used", () => {
    const report = buildContextReport(
      [
        session({ id: "a", skills: [skill("alpha"), skill("beta")] }),
        session({ id: "b", skills: [skill("alpha")] }),
      ],
      [{ skill: "alpha", invoked: false }],
    )
    const beta = skillOf(report, "beta")
    expect(beta).toMatchObject({ advertised: 1, completedCalls: 0, userInvocations: 0 })
    expect(report.neverUsed.count).toBe(1)
    expect(report.neverUsed.summedListTokens).toBe(beta.summedListTokens)
    expect(skillOf(report, "alpha").completedCalls).toBe(1)
  })

  // covers: context.skills
  test("uses count from any session given, and a used-only skill has no list cost", () => {
    const report = buildContextReport(
      [session({ id: "a", skills: [skill("alpha")] })],
      [
        { skill: "gamma", invoked: false },
        { skill: "alpha", invoked: false },
      ],
    )
    expect(skillOf(report, "alpha").completedCalls).toBe(1)
    expect(report.skills.find((s) => s.id === "gamma")).toMatchObject({
      advertised: 0,
      tokensPerSession: null,
      summedListTokens: 0,
      completedCalls: 1,
    })
    expect(report.neverUsed.count).toBe(0)
  })

  // covers: context.skills
  test("a user invocation keeps an advertised skill out of the never-used count", () => {
    const report = buildContextReport(
      [session({ id: "a", skills: [skill("alpha")] })],
      [{ skill: "alpha", invoked: true }],
    )
    expect(skillOf(report, "alpha")).toMatchObject({ completedCalls: 0, userInvocations: 1 })
    expect(report.neverUsed.count).toBe(0)
  })

  // covers: context.skills
  test("skills are sorted by their total list cost, then by name", () => {
    const report = buildContextReport(
      [
        session({ id: "a", skills: [skill("beta"), skill("alpha")] }),
        session({ id: "b", skills: [skill("alpha")] }),
      ],
      [],
    )
    expect(report.skills.map((s) => s.id)).toEqual(["alpha", "beta"])
    expect(report.skills[0]?.advertised).toBe(2)
  })

  // covers: context.estimated-parts
  test("the list is rendered as OpenCode renders it, and an empty list has its own sentence", () => {
    const one = buildContextReport([session({ id: "a", skills: [skill("alpha")] })], [])
    const rendered = [
      "<available_skills>",
      "  <skill>",
      "    <id>alpha</id>",
      "    <name>alpha</name>",
      `    <description>${skill("alpha").description}</description>`,
      "  </skill>",
      "</available_skills>",
    ].join("\n")
    expect(groupOf(one, "all").skillTokens).toBe(Math.round(0.41 * rendered.length))

    const none = buildContextReport([session({ id: "a", skills: [] })], [])
    expect(groupOf(none, "all").skillTokens).toBe(
      Math.round(0.41 * "No skills are currently available.".length),
    )
  })

  // covers: context.estimated-parts
  test("the medians cover estimated sessions and the parts add up to the measured start", () => {
    const report = buildContextReport(
      [
        session({
          id: "a",
          measured: 20_000,
          firstMessageChars: 100,
          partChars: { "core/instructions": 400 },
          skills: [skill("alpha")],
        }),
      ],
      [],
    )
    const all = groupOf(report, "all")
    expect(all.skillTokens).toBeGreaterThan(0)
    expect(all.skillShare).toBeGreaterThan(0)
    expect(all.skillShare).toBeLessThan(1)
    const parts =
      (all.skillTokens ?? 0) +
      (all.instructionTokens ?? 0) +
      (all.userTokens ?? 0) +
      (all.restTokens ?? 0)
    expect(parts).toBe(all.measured ?? 0)
  })

  // covers: context.ratio
  test("the ratio scales every estimated part, and a session with no list counts as zero", () => {
    const sessions = [session({ id: "a", firstMessageChars: 400, skills: [skill("alpha")] })]
    const low = groupOf(buildContextReport(sessions, [], 0.25), "all")
    const high = groupOf(buildContextReport(sessions, [], 0.5), "all")
    expect(Math.abs((high.skillTokens ?? 0) - 2 * (low.skillTokens ?? 0))).toBeLessThanOrEqual(1)
    expect(Math.abs((high.userTokens ?? 0) - 2 * (low.userTokens ?? 0))).toBeLessThanOrEqual(1)
  })

  // covers: context.skills
  test("the never-used per-session figure is the median over estimated sessions", () => {
    const report = buildContextReport(
      [
        session({ id: "a", skills: [skill("alpha"), skill("beta")] }),
        session({ id: "b", skills: [skill("alpha")] }),
      ],
      [{ skill: "alpha", invoked: false }],
    )
    const beta = skillOf(report, "beta")
    if (!beta.tokensPerSession) {
      throw new Error("beta has no per-session cost")
    }
    // Session a pays beta's entry once; session b pays nothing for it. The median is half of it.
    expect(report.neverUsed.perSession).toBe(beta.tokensPerSession / 2)
  })

  // covers: context.temp-directories
  test("a temp root matches Windows and POSIX paths, and only whole directory names", () => {
    const winTemp = String.raw`C:\Users\synthetic\AppData\Local\Temp`
    expect(isUnderTempRoot(`${winTemp}\\run-1`, [winTemp])).toBe(true)
    expect(isUnderTempRoot("c:/users/synthetic/appdata/local/temp/run-1", [winTemp], true)).toBe(
      true,
    )
    expect(isUnderTempRoot(String.raw`C:\Users\synthetic\AppData\Local\Temp2`, [winTemp])).toBe(
      false,
    )
    expect(isUnderTempRoot("/tmp/synthetic-eval", ["/tmp"])).toBe(true)
    expect(isUnderTempRoot("/tmpx/project", ["/tmp"])).toBe(false)
    expect(isUnderTempRoot("/work/project", ["/tmp", "/"])).toBe(false)
  })
})

describe("starting context uses each provider's measured ratio", () => {
  // covers: context.ratio
  test("a session uses its provider's ratio, and the report says which ratio each provider used", () => {
    const list = [skill("alpha"), skill("beta")]
    const anthropic = session({ id: "a", provider: "anthropic", skills: list, measured: 1e9 })
    const openai = session({ id: "o", provider: "openai", skills: list, measured: 1e9 })
    const report = buildContextReport([anthropic, openai], [])
    expect(skillTokensOf(anthropic)).toBe(Math.round(0.41 * renderedLength(list)))
    expect(skillTokensOf(openai)).toBe(Math.round(0.25 * renderedLength(list)))
    expect(report.providerRatios).toEqual({ anthropic: 0.41, openai: 0.25 })
    expect(report.ratio).toBe(0.41)
  })

  // covers: context.ratio
  test("a provider with no measured ratio uses the default ratio", () => {
    const other = session({
      id: "x",
      provider: "some-host",
      skills: [skill("alpha")],
      measured: 1e9,
    })
    const report = buildContextReport([other], [])
    expect(report.providerRatios).toEqual({ "some-host": 0.41 })
    expect(groupOf(report, "all").skillTokens).toBe(
      Math.round(0.41 * renderedLength([skill("alpha")])),
    )
  })

  // covers: context.ratio
  test("an override applies to every provider and clears the per-provider list", () => {
    const sessions = [
      session({ id: "a", provider: "anthropic", skills: [skill("alpha")], measured: 1e9 }),
      session({ id: "o", provider: "openai", skills: [skill("alpha")], measured: 1e9 }),
    ]
    const report = buildContextReport(sessions, [], 0.5)
    expect(report.ratio).toBe(0.5)
    expect(report.providerRatios).toEqual({})
    const all = groupOf(report, "all")
    expect(all.skillTokens).toBe(Math.round(0.5 * renderedLength([skill("alpha")])))
  })

  // covers: context.estimated-parts
  test("a session whose text fits its provider's ratio is not scaled, though the default would scale it", () => {
    const list = [skill("alpha"), skill("beta")]
    const measured = Math.round(0.3 * renderedLength(list))
    const openai = session({ id: "o", provider: "openai", skills: list, measured })
    expect(buildContextReport([openai], []).groups[0]?.coverage.scaled).toBe(0)
    expect(buildContextReport([openai], [], 0.41).groups[0]?.coverage.scaled).toBe(1)
  })
})

/** The skill tokens of one session, reported alone. */
const skillTokensOf = (s: ContextSession) => buildContextReport([s], []).groups[0]?.skillTokens

/** The characters of the rendered list, as the report renders it: wrapper and five lines per skill. */
function renderedLength(list: Array<SkillEntry>): number {
  const entries = list.map((s) =>
    [
      "  <skill>",
      `    <id>${s.id}</id>`,
      `    <name>${s.name}</name>`,
      `    <description>${s.description}</description>`,
      "  </skill>",
    ].join("\n"),
  )
  return ["<available_skills>", ...entries, "</available_skills>"].join("\n").length
}

describe("starting context never estimates more than the measured prompt", () => {
  test("estimated parts larger than the measured prompt are scaled down to fit it", () => {
    // Two skills render to about 260 characters, about 107 tokens at 0.41: more than 50 measured.
    const over = session({ id: "over", measured: 50, skills: [skill("alpha"), skill("beta")] })
    const all = buildContextReport([over], [], 0.41).groups[0]
    expect(all?.coverage.scaled).toBe(1)
    expect(all?.restTokens).toBeGreaterThanOrEqual(0)
    const parts = (all?.skillTokens ?? 0) + (all?.instructionTokens ?? 0) + (all?.userTokens ?? 0)
    expect(parts + (all?.restTokens ?? 0)).toBe(50)
  })

  test("a session whose estimated parts fit the measured prompt is not scaled", () => {
    const fits = session({ id: "fits", measured: 100_000, skills: [skill("alpha")] })
    expect(buildContextReport([fits], [], 0.41).groups[0]?.coverage.scaled).toBe(0)
  })
})
