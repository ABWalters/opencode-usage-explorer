import { describe, expect, test } from "bun:test"
import { detailTabs, resolveTab, tabAfterKey } from "../src/model/detail-tabs.ts"
import type { SessionDetail } from "../src/model/session-detail.ts"

const make = (over: Partial<SessionDetail> = {}) =>
  ({ tokens: 10, cost: 1, tools: [["read", 2]], agents: [{}], ...over }) as SessionDetail
const enabled = (d: SessionDetail, days = 1, breakdown = false) =>
  detailTabs(d, days, breakdown)
    .filter((t) => t.enabled)
    .map((t) => t.id)

describe("detailTabs", () => {
  test("a one-day session with one model and one agent has no timeline and no Breakdown", () => {
    expect(enabled(make())).toEqual(["drivers", "tools"])
  })
  test("a session that used several models or agents lists Breakdown first", () => {
    expect(enabled(make(), 1, true)[0]).toBe("breakdown")
  })
  test("subagents or several days enable the timeline", () => {
    expect(enabled(make({ agents: [{}, {}] as SessionDetail["agents"] }))).toContain("timeline")
    expect(enabled(make(), 3)).toContain("timeline")
  })
  test("no tools or no usage disables that tab", () => {
    expect(enabled(make({ tools: [] }))).toEqual(["drivers"])
    expect(enabled(make({ tokens: 0, cost: 0 }))).toEqual(["tools"])
  })
})

describe("resolveTab", () => {
  const tabs = detailTabs(make(), 1, false)
  test("keeps a tab that has data", () => expect(resolveTab(tabs, "tools")).toBe("tools"))
  test("falls back to the first tab that has data", () =>
    expect(resolveTab(tabs, "timeline")).toBe("drivers"))
})

describe("tabAfterKey", () => {
  const tabs = detailTabs(make(), 1, false)
  test("arrows skip empty tabs and wrap", () => {
    expect(tabAfterKey(tabs, "drivers", "ArrowRight")).toBe("tools")
    expect(tabAfterKey(tabs, "drivers", "ArrowLeft")).toBe("tools")
  })
  test("Home and End; other keys do nothing", () => {
    expect(tabAfterKey(tabs, "tools", "Home")).toBe("drivers")
    expect(tabAfterKey(tabs, "drivers", "End")).toBe("tools")
    expect(tabAfterKey(tabs, "drivers", "a")).toBeNull()
  })
})
