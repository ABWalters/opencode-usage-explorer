/** The widest strip label in px: a short month ("Dec") or a day number, at the strip's font size. */
export const LABEL_WIDTH = 22

/**
 * How many bars go by between shown labels, so each shown label has its own room. A bar and its
 * gap take `(width + gap) / bars` px together, so the labels are at least `labelWidth` px apart
 * when the step is the smallest whole number of bars that spans one label. `width` is the strip's
 * px width, `gap` the px between bars. Returns 1 (every label) when the strip has room for all.
 */
export function labelEvery(
  bars: number,
  width: number,
  gap: number,
  labelWidth: number = LABEL_WIDTH,
): number {
  if (bars <= 1 || width <= 0) {
    return 1
  }
  const pitch = (width + gap) / bars
  return Math.max(1, Math.ceil(labelWidth / pitch))
}
