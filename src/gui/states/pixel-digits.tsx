import { createMemo, For } from "solid-js"

const GLYPHS: Record<string, Array<string>> = {
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"],
  "3": ["111", "001", "111", "001", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"],
  "7": ["111", "001", "010", "010", "010"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "111"],
  ".": ["0", "0", "0", "0", "1"],
  "—": ["00000", "00000", "11111", "00000", "00000"],
  "*": ["00100", "10101", "01110", "10101", "00100"],
  $: ["010", "111", "100", "111", "001", "111", "010"],
  B: ["110", "101", "110", "101", "110"],
  M: ["10001", "11011", "10101", "10001", "10001"],
  K: ["101", "101", "110", "101", "101"],
}

type Dot = { x: number; y: number }

/** Lays a string out as 1×1 pixels on a grid. Glyphs with 7 rows hang one row above the baseline. */
function layout(value: string) {
  const rects: Array<Dot> = []
  let x = 0
  for (const char of value) {
    const glyph = GLYPHS[char]
    if (!glyph) {
      continue
    }
    const top = glyph.length === 7 ? -1 : 0
    glyph.forEach((row, i) => {
      row.split("").forEach((on, dx) => {
        if (on === "1") {
          rects.push({ x: x + dx, y: i + top })
        }
      })
    })
    x += (glyph[0]?.length ?? 1) + 1
  }
  const width = Math.max(x - 1, 1)
  const rows = rects.some((r) => r.y < 0) ? 7 : 5
  const top = rows === 7 ? -1 : 0
  return { rects, width, rows, top }
}

/** A value drawn as chunky pixel blocks, like the terminal stats screen. */
export function PixelDigits(props: { value: string; label: string }) {
  const grid = createMemo(() => layout(props.value))
  return (
    <svg
      class="tu-digits"
      viewBox={`0 ${grid().top} ${grid().width} ${grid().rows}`}
      role="img"
      aria-label={props.label}
      shape-rendering="crispEdges"
      style={{
        "aspect-ratio": `${grid().width} / ${grid().rows}`,
        "--rows": grid().rows,
      }}
    >
      <For each={grid().rects}>{(r) => <rect x={r.x} y={r.y} width="1" height="1" />}</For>
    </svg>
  )
}
