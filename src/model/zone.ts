/** Local-midnight maths for any IANA time zone, so the server buckets days the way the viewer's clock does. */

import { utcDayStart } from "../shared/time.ts"

export type Zone = {
  timeZone: string
  /** Start of the local day containing `ms`. */
  dayStart: (ms: number) => number
}

export type LocalTimeChoice = {
  instant: number
  date: string
  time: string
  offset: number
  label: string
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()
const zoneCache = new Map<string, Zone>()

function formatterFor(timeZone: string) {
  let formatter = formatterCache.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
    formatterCache.set(timeZone, formatter)
  }
  return formatter
}

function localParts(ms: number, timeZone: string) {
  const parts = formatterFor(timeZone).formatToParts(ms)
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]))
}

const dateText = (p: Record<string, string>) => `${p.year}-${p.month}-${p.day}`
const timeText = (p: Record<string, string>) => `${p.hour}:${p.minute}`

function offsetFromParts(ms: number, p: Record<string, string>) {
  const wall = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  )
  return wall - Math.floor(ms / 1000) * 1000
}

function offsetAt(ms: number, timeZone: string) {
  return offsetFromParts(ms, localParts(ms, timeZone))
}

function offsetLabel(offset: number) {
  const sign = offset < 0 ? "−" : "+"
  const minutes = Math.abs(offset) / 60_000
  return `UTC${sign}${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
}

/** The local date and clock at an instant in an IANA zone, plus its UTC offset. */
export function localTimeAt(ms: number, timeZone: string): LocalTimeChoice {
  const p = localParts(ms, timeZone)
  return {
    instant: ms,
    date: dateText(p),
    time: timeText(p),
    offset: offsetFromParts(ms, p),
    label: timeText(p),
  }
}

/**
 * Actual quarter-hour instants on a local date. Gaps are absent and repeated wall times carry
 * their distinct offsets, so a select value always identifies one instant.
 */
export function localTimeChoices(date: string, timeZone: string): Array<LocalTimeChoice> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return []
  }
  const [year, month, day] = date.split("-").map(Number)
  const anchor = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)
  const choices: Array<LocalTimeChoice> = []
  for (
    let instant = anchor - 18 * 60 * 60_000;
    instant <= anchor + 42 * 60 * 60_000;
    instant += 15 * 60_000
  ) {
    const choice = localTimeAt(instant, timeZone)
    if (choice.date === date && Number(choice.time.slice(-2)) % 15 === 0) {
      choices.push(choice)
    }
  }
  const counts = new Map<string, number>()
  for (const choice of choices) {
    counts.set(choice.time, (counts.get(choice.time) ?? 0) + 1)
  }
  return choices.map((choice) => ({
    ...choice,
    label:
      (counts.get(choice.time) ?? 0) > 1
        ? `${choice.time} · ${offsetLabel(choice.offset)}`
        : choice.time,
  }))
}

/** `tz` when it is a valid IANA name, else this machine's zone. */
export function zoneOf(tz?: string): Zone {
  const key = tz ?? ""
  const cached = zoneCache.get(key)
  if (cached) {
    return cached
  }
  let timeZone: string
  try {
    timeZone = new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone
  } catch {
    timeZone = new Intl.DateTimeFormat("en-US").resolvedOptions().timeZone
  }
  const dayStart = (ms: number) => {
    const atOffset = offsetAt(ms, timeZone)
    const clock = utcDayStart(ms + atOffset)
    // The offset at midnight can differ from the one at `ms` on a day the clocks change.
    return clock - offsetAt(clock - atOffset, timeZone)
  }
  const zone = { timeZone, dayStart }
  zoneCache.set(key, zone)
  return zone
}
