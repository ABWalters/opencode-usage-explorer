import { describe, expect, test } from "bun:test"
import { sessionPricingScopeMatches } from "../src/gui/state/session-pricing-scope.ts"

describe("session pricing scope", () => {
  test("withholds pricing while selected and rendered session details differ", () => {
    expect(sessionPricingScopeMatches("B", "A", undefined, [])).toBe(false)
    expect(sessionPricingScopeMatches("B", "B", undefined, [])).toBe(true)
  })

  test("withholds day pricing until the loaded detail has the same local day", () => {
    const selected = { start: 100, end: 200 }
    expect(sessionPricingScopeMatches("A", "A", selected, [])).toBe(false)
    expect(
      sessionPricingScopeMatches("A", "A", selected, [{ start: 100, end: 199, tokens: 1 }]),
    ).toBe(false)
    expect(sessionPricingScopeMatches("A", "A", selected, [{ ...selected, tokens: 0 }])).toBe(false)
    expect(sessionPricingScopeMatches("A", "A", selected, [{ ...selected, tokens: 1 }])).toBe(true)
  })
})
