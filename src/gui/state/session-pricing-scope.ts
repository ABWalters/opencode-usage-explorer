type DayWindow = { start: number; end: number }
type SessionDay = DayWindow & { tokens: number }

/** Do not price a selection against a stale session summary or a different loaded day. */
export function sessionPricingScopeMatches(
  selectedId: string,
  renderedId: string | undefined,
  selectedDay: DayWindow | undefined,
  renderedDays: Array<SessionDay> | undefined,
): boolean {
  if (selectedId !== renderedId) {
    return false
  }
  if (!selectedDay) {
    return true
  }
  return (
    renderedDays?.some(
      (day) => day.tokens > 0 && day.start === selectedDay.start && day.end === selectedDay.end,
    ) ?? false
  )
}
