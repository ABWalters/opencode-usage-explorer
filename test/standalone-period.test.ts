import { describe, expect, test } from "bun:test"
import { parseUsageArgs } from "../src/standalone/usage-args.ts"
import { UsageArgumentError, resolvePeriod } from "../src/standalone/period.ts"

const instant = Date.parse("2026-12-16T18:00:00Z")

describe("standalone period selection", () => {
  // covers: usage.cli-period
  test("defaults to the last seven rolling days and local time zone", () => {
    const period = resolvePeriod({}, instant)
    expect(period.from).toBe(instant - 7 * 24 * 60 * 60 * 1000)
    expect(period.to).toBe(instant)
    expect(period.kind).toBe("last")
    expect(period.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")
  })

  // covers: usage.cli-period
  test("selects this week from Monday at local midnight", () => {
    const period = resolvePeriod({ thisWeek: true, tz: "Europe/Berlin" }, instant)
    expect(period.fromDate).toBe("2026-12-14")
    expect(period.toDate).toBe("2026-12-16")
    expect(new Date(period.from).toISOString()).toBe("2026-12-13T23:00:00.000Z")
  })

  // covers: usage.cli-period
  test("includes local date endpoints through the next local midnight", () => {
    const period = resolvePeriod(
      { from: "2026-03-08", to: "2026-03-09", tz: "America/Los_Angeles" },
      instant,
    )
    expect(period.fromDate).toBe("2026-03-08")
    expect(period.toDate).toBe("2026-03-09")
    expect(period.from).toBe(Date.parse("2026-03-08T08:00:00Z"))
    expect(period.to).toBe(Date.parse("2026-03-10T06:59:59.999Z"))
  })

  test("uses the first repeated local midnight for both explicit date bounds", () => {
    const period = resolvePeriod(
      { from: "2025-11-02", to: "2025-11-02", tz: "America/Havana" },
      instant,
    )
    expect(period.from).toBe(Date.parse("2025-11-02T04:00:00Z"))
    expect(period.to).toBe(Date.parse("2025-11-03T05:00:00Z") - 1)
  })

  test("uses the first instant of Santiago's date when midnight is skipped", () => {
    const period = resolvePeriod(
      { from: "2025-09-07", to: "2025-09-07", tz: "America/Santiago" },
      instant,
    )
    expect(period.from).toBe(Date.parse("2025-09-07T04:00:00Z"))
    expect(period.to).toBe(Date.parse("2025-09-08T03:00:00Z") - 1)
  })

  test("ends before Havana's repeated midnight and advances over skipped dates", () => {
    const havana = resolvePeriod(
      { from: "2025-11-01", to: "2025-11-01", tz: "America/Havana" },
      instant,
    )
    expect(havana.to).toBe(Date.parse("2025-11-02T04:00:00Z") - 1)

    expect(() =>
      resolvePeriod({ from: "2011-12-30", to: "2011-12-30", tz: "Pacific/Apia" }, instant),
    ).toThrow(/does not exist/)
    const apia = resolvePeriod(
      { from: "2011-12-29", to: "2011-12-29", tz: "Pacific/Apia" },
      instant,
    )
    expect(apia.to).toBe(Date.parse("2011-12-30T10:00:00Z") - 1)
  })

  // covers: usage.cli-period, usage.cli-range-limit
  test("rejects conflicting, incomplete, malformed and oversized periods", () => {
    expect(() => resolvePeriod({ last: "7d", thisWeek: true }, instant)).toThrow(UsageArgumentError)
    expect(() => resolvePeriod({ from: "2026-12-01" }, instant)).toThrow(UsageArgumentError)
    expect(() => resolvePeriod({ from: "2026-02-30", to: "2026-03-01" }, instant)).toThrow(
      UsageArgumentError,
    )
    expect(() => resolvePeriod({ last: "31d" }, instant)).toThrow(UsageArgumentError)
    expect(() =>
      resolvePeriod({ from: "2026-11-01", to: "2026-12-01", tz: "America/Los_Angeles" }, instant),
    ).toThrow(/30-day usage limit/)
  })

  test("counts dates, so 30 dates across a daylight-saving change still fit", () => {
    // The clocks go back in Los Angeles on 1 Nov 2026: the span is 30 days plus one hour.
    const period = resolvePeriod(
      { from: "2026-11-01", to: "2026-11-30", tz: "America/Los_Angeles" },
      instant,
    )
    expect(period).toMatchObject({ fromDate: "2026-11-01", toDate: "2026-11-30" })
  })

  // covers: usage.cli-command, usage.cli-errors
  test("rejects invalid IANA zones and malformed flags", () => {
    expect(() => resolvePeriod({ tz: "Not/AZone" }, instant)).toThrow(/IANA/)
    expect(() => parseUsageArgs(["--by", "bogus"])).toThrow(UsageArgumentError)
    expect(() =>
      parseUsageArgs(["--this-week", "--from", "2026-12-01", "--to", "2026-12-02"]),
    ).toThrow(UsageArgumentError)
  })
})
