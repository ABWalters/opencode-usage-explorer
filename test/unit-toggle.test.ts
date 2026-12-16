import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createUi } from "../src/gui/state/ui.ts"
import { unitToggle } from "../src/gui/copy/unit.ts"

describe("the unit toggle", () => {
  test("a click names the other unit, and switching twice returns", () => {
    expect(unitToggle("tokens").next).toBe("cost")
    expect(unitToggle("cost").next).toBe("tokens")
  })

  test("switching the metric flips the label and the next unit", () => {
    createRoot((dispose) => {
      const ui = createUi()
      expect(unitToggle(ui.metric()).label).toBe("Tokens")
      ui.setMetric(unitToggle(ui.metric()).next)
      expect(ui.metric()).toBe("cost")
      expect(unitToggle(ui.metric())).toMatchObject({ label: "Cost", next: "tokens" })
      ui.setMetric(unitToggle(ui.metric()).next)
      expect(unitToggle(ui.metric()).label).toBe("Tokens")
      dispose()
    })
  })
})
