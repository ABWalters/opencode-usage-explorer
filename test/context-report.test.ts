import { describe, expect, test } from "bun:test"
import { buildContextReport } from "../src/model/context-report.ts"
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
    directory: "/work/synthetic-repo",
    firstAt: 0,
    measured: 10_000,
    userChars: 0,
    compacted: false,
    record: true,
    skills: [],
    partChars: {},
    ...overrides,
  }
}

const groupOf = (report: ReturnType<typeof buildContextReport>, key: string) => {
  const group = report.groups.find((g) => g.key === key)
  if (!group) {
    throw new Error(`no group ${key}`)
  }
  return group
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
    expect(report.groups.map((g) => g.key)).toEqual([
      "all",
      "main",
      "subagent",
      "explore",
      "build",
      "plan",
    ])
    expect(groupOf(report, "main").coverage.sessions).toBe(2)
    expect(groupOf(report, "subagent").coverage.sessions).toBe(2)
  })

  // covers: context.skills
  test("a skill advertised but never loaded in the period is counted as never loaded", () => {
    const report = buildContextReport(
      [
        session({ id: "a", skills: [skill("alpha"), skill("beta")] }),
        session({ id: "b", skills: [skill("alpha")] }),
      ],
      [{ skill: "alpha", invoked: false }],
    )
    const beta = report.skills.find((s) => s.id === "beta")
    if (!beta) {
      throw new Error("beta is missing from the report")
    }
    expect(beta).toMatchObject({ advertised: 1, loads: 0, invoked: 0 })
    expect(report.neverLoaded.count).toBe(1)
    expect(report.neverLoaded.sessionTokens).toBe(beta.sessionTokens)
    expect(report.skills.find((s) => s.id === "alpha")?.loads).toBe(1)
  })

  // covers: context.session-set
  test("loads count from any session given, and a loaded-only skill has no list cost", () => {
    const report = buildContextReport(
      [session({ id: "a", skills: [skill("alpha")] })],
      [
        { skill: "gamma", invoked: false },
        { skill: "alpha", invoked: false },
      ],
    )
    expect(report.skills.find((s) => s.id === "alpha")?.loads).toBe(1)
    expect(report.skills.find((s) => s.id === "gamma")).toMatchObject({
      advertised: 0,
      tokensPerSession: null,
      sessionTokens: 0,
      loads: 1,
    })
    expect(report.neverLoaded.count).toBe(0)
  })

  // covers: context.skills
  test("a user invocation keeps an advertised skill out of the never-loaded count", () => {
    const report = buildContextReport(
      [session({ id: "a", skills: [skill("alpha")] })],
      [{ skill: "alpha", invoked: true }],
    )
    expect(report.skills.find((s) => s.id === "alpha")).toMatchObject({ loads: 0, invoked: 1 })
    expect(report.neverLoaded.count).toBe(0)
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
  test("the medians cover estimated sessions and the parts add up to the measured start", () => {
    const report = buildContextReport(
      [
        session({
          id: "a",
          measured: 20_000,
          userChars: 100,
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
    const sessions = [session({ id: "a", userChars: 400, skills: [skill("alpha")] })]
    const low = groupOf(buildContextReport(sessions, [], 0.25), "all")
    const high = groupOf(buildContextReport(sessions, [], 0.5), "all")
    expect(Math.abs((high.skillTokens ?? 0) - 2 * (low.skillTokens ?? 0))).toBeLessThanOrEqual(1)
    expect(Math.abs((high.userTokens ?? 0) - 2 * (low.userTokens ?? 0))).toBeLessThanOrEqual(1)
  })

  // covers: context.skills
  test("the never-loaded per-session figure is the median over estimated sessions", () => {
    const report = buildContextReport(
      [
        session({ id: "a", skills: [skill("alpha"), skill("beta")] }),
        session({ id: "b", skills: [skill("alpha")] }),
      ],
      [{ skill: "alpha", invoked: false }],
    )
    const beta = report.skills.find((s) => s.id === "beta")
    if (!beta?.tokensPerSession) {
      throw new Error("beta has no per-session cost")
    }
    // Session a pays beta's entry once; session b pays nothing for it. The median is half of it.
    expect(report.neverLoaded.perSession).toBe(beta.tokensPerSession / 2)
  })
})
