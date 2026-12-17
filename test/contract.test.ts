import { describe, expect, test } from "bun:test"
import { TokenUsageRPC } from "../src/wire/contract.ts"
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
    const bad = TokenUsageRPC.methods.toolCallList.input["~standard"].validate({ id: "s" })
    expect((bad as { issues?: Array<unknown> }).issues?.length).toBeGreaterThan(0)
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
