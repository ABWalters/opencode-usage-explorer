import { describe, expect, test } from "bun:test"
import { TokenUsageRPC } from "../src/wire/contract.ts"
import { SESSION_DAYS_MAX } from "../src/wire/sessions.ts"
import { validInput, validOutput } from "./contract-kit.ts"

describe("contract", () => {
  test("every method has a Standard Schema input and output", () => {
    for (const [name, m] of Object.entries(TokenUsageRPC.methods)) {
      expect(typeof m.input["~standard"].validate, name).toBe("function")
      expect(typeof m.output["~standard"].validate, name).toBe("function")
    }
  })

  test("inputs reject a wrong shape and keep the optional fields optional", () => {
    validInput("totals", { from: 0, to: 1, bar: "hour" })
    validInput("totals", { tz: "UTC", from: 0, to: 1, bar: "day" })
    expect(
      TokenUsageRPC.methods.totals.input["~standard"].validate({ from: 0, to: 1 }),
    ).toHaveProperty("issues")
    validInput("toolCallList", { id: "s", sort: "slowest", offset: 0, limit: 10 })
    validInput("toolCallList", {
      id: "s",
      sort: "slowest",
      offset: 0,
      limit: 10,
      failedOnly: true,
    })
    const bad = TokenUsageRPC.methods.toolCallList.input["~standard"].validate({ id: "s" })
    expect((bad as { issues?: Array<unknown> }).issues?.length).toBeGreaterThan(0)
  })

  test("sessions take an optional zone, and a session's days are bounded", () => {
    validInput("sessions", { from: 0, to: 1, models: [], limit: 5 })
    validInput("sessions", { from: 0, to: 1, models: [], limit: 5, tz: "Europe/Berlin" })
    const badZone = TokenUsageRPC.methods.sessions.input["~standard"].validate({
      from: 0,
      to: 1,
      models: [],
      limit: 5,
      tz: 5,
    }) as { issues?: Array<unknown> }
    expect(badZone.issues?.length).toBeGreaterThan(0)

    const day = { day: 0, tokens: 1, cost: 0 }
    const item = { id: "s", title: "", tokens: 1, cost: 0, first: 0, last: 1, model: -1 }
    const session = (days: Array<typeof day>) => ({
      sessions: [{ ...item, days }],
      total: { tokens: 1, cost: 0 },
    })
    validOutput("sessions", session(Array.from({ length: SESSION_DAYS_MAX }, () => day)))
    const tooMany = TokenUsageRPC.methods.sessions.output["~standard"].validate(
      session(Array.from({ length: SESSION_DAYS_MAX + 1 }, () => day)),
    ) as { issues?: Array<unknown> }
    expect(tooMany.issues?.length).toBeGreaterThan(0)
  })

  test("an output with an unbounded list is rejected", () => {
    const rows = Array.from({ length: 7000 }, () => ({
      m: 0,
      a: 0,
      t: 0,
      input: 0,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
    }))
    const result = TokenUsageRPC.methods.totals.output["~standard"].validate({
      models: [],
      agents: [],
      rows,
    }) as { issues?: Array<unknown> }
    expect(result.issues?.length).toBeGreaterThan(0)
    validOutput("totals", { models: [], agents: [], rows: rows.slice(0, 10) })
  })
})
