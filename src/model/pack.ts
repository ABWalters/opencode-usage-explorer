type Tile = { id: string; x: number; y: number; w: number; h: number }
type Item = { id: string; value: number }

/**
 * Fills the area edge to edge with rows of tiles, in value order: the biggest tile is top-left and
 * sizes fall left to right, then row by row. The row breaks are the ones that keep every tile as
 * close to square as possible overall (cheapest split of the sorted list into rows).
 */
export function packRows(items: Array<Item>, width: number, height: number): Array<Tile> {
  if (items.length === 0) {
    return []
  }
  const sorted = [...items].sort((a, b) => b.value - a.value)
  const scale = (width * height) / sorted.reduce((n, it) => n + it.value, 0)
  const areas = sorted.map((it) => it.value * scale)
  const rowCost = (from: number, to: number) => {
    const rowHeight = areas.slice(from, to).reduce((n, a) => n + a, 0) / width
    return areas.slice(from, to).reduce((n, a) => n + Math.log(a / rowHeight / rowHeight) ** 2, 0)
  }
  // best[end]: the cheapest split of the first `end` items into rows, and where its last row starts.
  const best: Array<{ cost: number; from: number }> = [{ cost: 0, from: 0 }]
  for (let end = 1; end <= sorted.length; end++) {
    let pick = { cost: Infinity, from: 0 }
    for (let from = 0; from < end; from++) {
      const cost = (best[from]?.cost ?? 0) + rowCost(from, end)
      if (cost < pick.cost) {
        pick = { cost, from }
      }
    }
    best[end] = pick
  }
  const rows: Array<[number, number]> = []
  for (let end = sorted.length; end > 0; end = best[end]?.from ?? 0) {
    rows.unshift([best[end]?.from ?? 0, end])
  }
  const tiles: Array<Tile> = []
  let y = 0
  for (const [start, end] of rows) {
    const rowHeight = areas.slice(start, end).reduce((n, a) => n + a, 0) / width
    let x = 0
    for (let i = start; i < end; i++) {
      const w = (areas[i] ?? 0) / rowHeight
      tiles.push({ id: sorted[i]?.id ?? "", x, y, w, h: rowHeight })
      x += w
    }
    y += rowHeight
  }
  return tiles
}
