/** Local-midnight maths for any IANA time zone, so the server buckets days the way the viewer's clock does. */

const HOUR = 3_600_000
const DAY = 24 * HOUR

export type Zone = {
  timeZone: string
  /** Start of the local day containing `ms`. */
  dayStart: (ms: number) => number
}

/** `tz` when it is a valid IANA name, else this machine's zone. */
export function zoneOf(tz?: string): Zone {
  let timeZone: string
  try {
    timeZone = new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone
  } catch {
    timeZone = new Intl.DateTimeFormat("en-US").resolvedOptions().timeZone
  }
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  })
  /** Local clock minus UTC at `ms`, in ms. */
  const offset = (ms: number) => {
    const p: Record<string, number> = {}
    for (const part of format.formatToParts(ms))
      if (part.type !== "literal") p[part.type] = Number(part.value)
    return (
      Date.UTC(
        p.year as number,
        (p.month as number) - 1,
        p.day as number,
        p.hour as number,
        p.minute as number,
        p.second as number,
      ) -
      Math.floor(ms / 1000) * 1000
    )
  }
  const dayStart = (ms: number) => {
    const clock = Math.floor((ms + offset(ms)) / DAY) * DAY
    // The offset at midnight can differ from the one at `ms` on a day the clocks change.
    return clock - offset(clock - offset(ms))
  }
  return { timeZone, dayStart }
}
