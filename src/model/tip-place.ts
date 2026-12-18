/**
 * Where a day's hover card goes beside its bar. The card opens to the right of the bar when that
 * side has room, else to the left, else to the side with more room; it is then moved back inside
 * the plot. All pure: the plot's width comes from the caller, so no DOM is read here.
 */

/** The gap between a bar's column and the card. */
const GAP = 4

export type TipPlacement = {
  /** `true` opens the card to the left of the bar. */
  flip: boolean
  /** Pixels to move the card (negative moves it left) so it stays inside the plot. */
  shift: number
}

export function placeTip(input: {
  /** The hovered bar's index. */
  index: number
  /** How many bars the plot has. */
  count: number
  /** The card's width in pixels. */
  cardWidth: number
  /** The plot's width in pixels; the bars share it equally. */
  areaWidth: number
}): TipPlacement {
  const { index, count, cardWidth, areaWidth } = input
  if (count <= 0) {
    return { flip: false, shift: 0 }
  }
  const slot = areaWidth / count
  const left = index * slot
  const rightRoom = areaWidth - (left + slot) - GAP
  const leftRoom = left - GAP
  const flip = rightRoom >= cardWidth ? false : leftRoom >= cardWidth ? true : leftRoom > rightRoom
  const wanted = flip ? left - GAP - cardWidth : left + slot + GAP
  const fitted = Math.min(Math.max(wanted, 0), Math.max(0, areaWidth - cardWidth))
  return { flip, shift: fitted - wanted }
}
