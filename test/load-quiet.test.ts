import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import { createLoad } from "../src/gui/state/load.ts"

const settle = () => new Promise((r) => setTimeout(r, 0))

describe("createLoad quiet flag", () => {
  test("a background re-poll is loading but quiet, so the view does not dim", async () => {
    await createRoot(async (dispose) => {
      const load = createLoad(
        () => "k",
        async () => 1,
      )
      await settle()
      expect(load.loading()).toBe(false)
      load.repoll()
      expect(load.loading()).toBe(true)
      expect(load.quiet()).toBe(true)
      await settle()
      expect(load.loading()).toBe(false)
      dispose()
    })
  })

  test("a Retry is a user reload: loading and not quiet", async () => {
    await createRoot(async (dispose) => {
      const load = createLoad(
        () => "k",
        async () => 1,
      )
      await settle()
      load.retry()
      expect(load.loading()).toBe(true)
      expect(load.quiet()).toBe(false)
      await settle()
      dispose()
    })
  })
})
