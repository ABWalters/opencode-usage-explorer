import { describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { reportTotals, standaloneTotals } from "../src/server/report.ts"
import { executeUsage, textReport, usageFailureMessage } from "../src/standalone/cli.ts"
import { DbError } from "../src/server/db/errors.ts"
import { tree } from "./server-fixture.ts"
import { withTempDir } from "./tmp-kit.ts"
import { OTHER_AGENT_OVERFLOW_KEY } from "../src/model/agent-key.ts"
import { MODEL_OVERFLOW_KEY } from "../src/model/model-key.ts"

const row = (model: string, agent: string, tokens: number, cost: number) => ({
  q: 1,
  model,
  agent,
  input: tokens,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost,
})

describe("exact standalone reports", () => {
  // covers: usage.cli-report-json, usage.standalone-shared-core, usage.serve-exact-totals
  test("keeps all groups and exact totals before any chart display cap", () => {
    const data = {
      groups: Array.from({ length: 205 }, (_, i) =>
        row(`provider/model-${i.toString().padStart(3, "0")}`, "worker", i + 1, i / 100),
      ),
      sessions: [],
    }
    const report = reportTotals(data, "model")
    expect(report.groups).toHaveLength(205)
    expect(report.groups[0]?.key).toBe("provider/model-204")
    expect(report.totals.tokens).toBe((205 * 206) / 2)
    expect(report.totals.recordedUsd).toBeCloseTo((204 * 205) / 200)
  })

  // covers: usage.cli-report-json
  test("aggregates repeated models and maps absent agents to unknown", () => {
    const report = reportTotals(
      { groups: [row("provider/a", "", 4, 1.25), row("provider/a", "", 3, 0.75)], sessions: [] },
      "agent",
    )
    expect(report).toEqual({
      totals: { tokens: 7, recordedUsd: 2 },
      groups: [{ key: "unknown", name: "unknown", tokens: 7, recordedUsd: 2 }],
    })
  })

  test("standalone exact totals match the CLI above the bounded chart-slice limit", () => {
    const groups = []
    for (let model = 0; model < 205; model++) {
      for (let agent = 0; agent < 20; agent++) {
        for (const q of [0, 96]) {
          groups.push({
            q,
            model: `provider/model-${model}`,
            agent: `agent-${(model + agent) % 55}`,
            input: 1,
            output: 0,
            reasoning: 0,
            cacheRead: 0,
            cacheWrite: 0,
            cost: 0.001,
          })
        }
      }
    }
    const data = { groups, sessions: [] }
    const dashboard = standaloneTotals(data, { from: 0, to: 2 * 24 * 60 * 60 * 1000, bar: "day" })
    expect(dashboard.chart.rows.length).toBeLessThan(5000)
    expect(dashboard.chart.rows.length).toBeGreaterThan(0)
    expect(dashboard.omitted?.model.totals.tokens).toBe(4100)
    expect(dashboard.omitted?.agent.totals.tokens).toBe(4100)
    expect(dashboard.omitted?.model.groups).toHaveLength(200)
    expect(dashboard.omitted?.agent.groups).toHaveLength(50)
    expect(dashboard.omitted?.model.groups.some((group) => group.key === MODEL_OVERFLOW_KEY)).toBe(
      true,
    )
    expect(
      dashboard.omitted?.agent.groups.some(
        (group) => group.name === "Other agents" && group.key !== "other",
      ),
    ).toBe(true)
    expect(dashboard.model).toEqual(reportTotals(data, "model"))
    expect(dashboard.agent).toEqual(reportTotals(data, "agent"))
    expect(dashboard.model.totals.tokens).toBe(2 * 4100)
    expect(dashboard.model.totals.recordedUsd).toBeCloseTo(2 * 4100 * 0.001)
    expect(dashboard.agent.totals).toEqual(dashboard.model.totals)
    expect(dashboard.modelAgents.length).toBeLessThanOrEqual(200 * 50)
    expect(dashboard.modelAgents.reduce((total, group) => total + group.tokens, 0)).toBe(
      dashboard.model.totals.tokens,
    )
    expect(
      dashboard.modelAgents.every(
        (group) => group.model >= 0 && group.model < 200 && group.agent >= 0 && group.agent < 50,
      ),
    ).toBe(true)
  })

  test("reports a bucket omitted whole when it alone exceeds the chart slice cap", () => {
    const groups = Array.from({ length: 125 * 60 }, (_, index) => ({
      q: 0,
      model: `provider/model-${Math.floor(index / 60)}`,
      agent: `agent-${index % 60}`,
      input: 1,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0.001,
    }))
    const dashboard = standaloneTotals(
      { groups, sessions: [] },
      { from: 0, to: 24 * 60 * 60 * 1000, bar: "day" },
    )
    expect(dashboard.chart.rows).toHaveLength(0)
    expect(dashboard.omitted?.model.totals.tokens).toBe(groups.length)
    expect(dashboard.omitted?.agent.totals.recordedUsd).toBeCloseTo(groups.length * 0.001)
  })

  // covers: usage.subscription-api-estimate
  test("keeps omitted-day aggregates keyed to parent groups and real Other identities", () => {
    const dashboard = standaloneTotals(
      {
        groups: [
          row("provider/kept", "agent-kept", 2, 0.02),
          row("provider/overflow", "agent-overflow", 3, 0.03),
          row("other/other", "other", 5, 0.05),
        ],
        sessions: [],
      },
      {
        from: 0,
        to: 24 * 60 * 60 * 1000,
        bar: "day",
        parentModelKeys: ["other/other", "provider/kept", MODEL_OVERFLOW_KEY],
        parentAgentKeys: ["other", "agent-kept", OTHER_AGENT_OVERFLOW_KEY],
      },
    )
    expect(dashboard.modelAgents).toEqual([
      {
        model: 1,
        agent: 1,
        tokens: 2,
        input: 2,
        output: 0,
        cache: 0,
        recordedUsd: 0.02,
      },
      {
        model: 2,
        agent: 2,
        tokens: 3,
        input: 3,
        output: 0,
        cache: 0,
        recordedUsd: 0.03,
      },
      {
        model: 0,
        agent: 0,
        tokens: 5,
        input: 5,
        output: 0,
        cache: 0,
        recordedUsd: 0.05,
      },
    ])
  })

  test("unexpected database worker errors are masked while operator errors stay clear", () => {
    expect(usageFailureMessage(new DbError("worker-crashed", "raw /private/db path"))).toBe(
      "Could not read OpenCode usage.",
    )
    expect(usageFailureMessage(new DbError("database-missing", "Check --database /local/db"))).toBe(
      "Check --database /local/db",
    )
  })

  test("text reports retain sub-cent recorded USD", () => {
    const report = textReport({
      groupBy: "model",
      period: { from: "2026-12-01", to: "2026-12-01", timeZone: "UTC", kind: "dates" },
      totals: { tokens: 5, recordedUsd: 0.004200001 },
      groups: [
        { key: "provider/model", name: "provider/model", tokens: 4, recordedUsd: 0.0042 },
        { key: "provider/tiny", name: "provider/tiny", tokens: 1, recordedUsd: 1e-9 },
      ],
    })
    expect(report).toContain("Recorded USD: $0.004200001")
    expect(report).toContain("provider/model\t4\t$0.0042")
    expect(report).toContain("provider/tiny\t1\t$1e-9")
  })

  // covers: usage.cli-command, usage.cli-errors
  // covers: usage.cli-report-json
  // covers: usage.cli-report-text
  // covers: usage.cli-pricing-json
  // covers: usage.standalone-api-estimate
  test("CLI emits deterministic JSON and does not include estimate unless opted in", async () => {
    const { dir, cleanup } = withTempDir("usage-report-")
    const path = join(dir, "opencode.db")
    const db = tree()
    writeFileSync(path, db.serialize())
    db.close()
    try {
      const report = await executeUsage(
        ["--by", "model", "--last", "7d", "--json", "--database", path],
        10_000,
      )
      expect(report.exitCode).toBe(0)
      expect(report.stdout.endsWith("\n")).toBe(true)
      const parsed = JSON.parse(report.stdout) as Record<string, unknown>
      expect(parsed.schemaVersion).toBe(1)
      expect(parsed.groupBy).toBe("model")
      expect(parsed).not.toHaveProperty("apiPricing")
      expect(parsed).toHaveProperty("groups")

      const text = await executeUsage(["--by", "agent", "--last", "7d", "--database", path], 10_000)
      expect(text.stdout).toContain("Usage by agent")
      expect(text.stdout).toContain("Recorded USD")

      const priced = await executeUsage(
        ["--by", "model", "--last", "7d", "--json", "--api-pricing", "--database", path],
        10_000,
      )
      const pricedJson = JSON.parse(priced.stdout) as Record<string, unknown>
      expect(pricedJson).toHaveProperty("apiPricing")
    } finally {
      cleanup()
    }
  })
})
