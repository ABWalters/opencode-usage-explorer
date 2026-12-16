import { describe, expect, test } from "bun:test"
import { modelColor } from "../src/gui/ui/model-color.ts"

describe("modelColor", () => {
  test("cycles through the eight model shades by index", () => {
    expect(modelColor(0)).toBe("var(--tu-m0)")
    expect(modelColor(7)).toBe("var(--tu-m7)")
    expect(modelColor(8)).toBe("var(--tu-m0)")
  })

  test("a missing model gets the one defined fallback, never an undefined shade", () => {
    expect(modelColor(-1)).toBe("var(--muted)")
    expect(modelColor(Number.NaN)).toBe("var(--muted)")
  })
})
