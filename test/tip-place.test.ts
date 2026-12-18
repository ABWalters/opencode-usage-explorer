import { describe, expect, test } from "bun:test"
import { placeTip } from "../src/model/tip-place.ts"

const WIDE = 232
const NARROW = 200

describe("placeTip", () => {
  test("opens to the right of a bar with room for the card", () => {
    expect(placeTip({ index: 10, count: 30, cardWidth: WIDE, areaWidth: 700 })).toEqual({
      flip: false,
      shift: 0,
    })
  })

  test("opens left when the right side is too short, even far from the last two bars", () => {
    // Bar 20 of 30 on a 700px plot leaves about 206px to its right: less than the card.
    expect(placeTip({ index: 20, count: 30, cardWidth: WIDE, areaWidth: 700 })).toEqual({
      flip: true,
      shift: 0,
    })
  })

  test("the last bar opens left without a shift on a wide plot", () => {
    expect(placeTip({ index: 29, count: 30, cardWidth: WIDE, areaWidth: 700 })).toEqual({
      flip: true,
      shift: 0,
    })
  })

  test("the narrow card fits on the right where the wide one would flip", () => {
    // Bar 20 of 30 on a 700px plot leaves 206px to the right: too short for 232px, enough for 200px.
    const wide = placeTip({ index: 20, count: 30, cardWidth: WIDE, areaWidth: 700 })
    const narrow = placeTip({ index: 20, count: 30, cardWidth: NARROW, areaWidth: 700 })
    expect(wide.flip).toBe(true)
    expect(narrow.flip).toBe(false)
  })

  test("when neither side fits, the card stays inside the plot by a shift", () => {
    // 3 bars on a 300px plot: each side has 96px, the card needs 200px.
    const p = placeTip({ index: 1, count: 3, cardWidth: NARROW, areaWidth: 300 })
    expect(p.flip).toBe(false)
    // Card spans 100 to 300 of the plot: the right-hand start (204) moved back by 104px.
    expect(p.shift).toBe(-104)
  })

  test("a card wider than the plot pins to the plot's left edge", () => {
    // Bar 2 of 3 on a 150px plot: the left side has 96px, the right side none. The card opens
    // left, and its left edge (-136px) moves to 0.
    expect(placeTip({ index: 2, count: 3, cardWidth: WIDE, areaWidth: 150 })).toEqual({
      flip: true,
      shift: 136,
    })
  })
})
