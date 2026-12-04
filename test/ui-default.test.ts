import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createUi } from "../src/gui/state/ui.ts"
import { DEFAULT_PERIOD } from "../src/model/period.ts"

describe("default period", () => {
  test("opens on the week (last 7 days) range", () => {
    createRoot((dispose) => {
      const ui = createUi()
      expect(ui.span()).toBe("week")
      expect(ui.period()).toEqual(DEFAULT_PERIOD)
      dispose()
    })
  })
})
