import { describe, expect, test } from "bun:test"
import { modelPricingStatus } from "../src/model/model-pricing-status.ts"

const ready = {
  enabled: true,
  periodCurrent: true,
  hasUsage: true,
  selectedDayHasRows: true,
  requestAvailable: true,
  requestStatus: undefined,
  result: undefined,
} as const

describe("Model API pricing status", () => {
  test("settles an empty selected day and reloads a retained day", () => {
    expect(
      modelPricingStatus({ ...ready, selectedDayHasRows: false, requestAvailable: false }),
    ).toBe("not-applicable")
    expect(modelPricingStatus(ready)).toBe("loading")
    expect(
      modelPricingStatus({
        ...ready,
        requestStatus: undefined,
        result: { unavailable: false },
      }),
    ).toBeUndefined()
  })

  test("keeps a period transition and in-flight request pending", () => {
    expect(modelPricingStatus({ ...ready, periodCurrent: false, requestAvailable: false })).toBe(
      "loading",
    )
    expect(modelPricingStatus({ ...ready, requestStatus: "loading" })).toBe("loading")
  })
})
