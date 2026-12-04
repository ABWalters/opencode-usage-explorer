import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createUi } from "../src/gui/state/ui.ts"
import { unitToggle } from "../src/model/unit.ts"

describe("the unit toggle", () => {
  test("shows the unit on screen and names the one a click switches to", () => {
    expect(unitToggle("tokens")).toEqual({
      label: "Tokens",
      next: "cost",
      aria: "Showing tokens. Switch to cost",
    })
    expect(unitToggle("cost")).toEqual({
      label: "Cost",
      next: "tokens",
      aria: "Showing cost. Switch to tokens",
    })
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
