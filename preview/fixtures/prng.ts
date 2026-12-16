/** Small seeded PRNG (mulberry32): the same seed gives the same fixture every time. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d_2b_79_f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

export type Random = ReturnType<typeof seededRandom>

/** The PRNG with the helpers the generator draws from; every draw advances the same sequence. */
export function seededRandom(seed: number) {
  const rng = mulberry32(seed)
  const int = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1))
  const weighted = <T>(items: Array<[T, number]>): T => {
    const total = items.reduce((n, [, w]) => n + w, 0)
    let x = rng() * total
    for (const [v, w] of items) {
      x -= w
      if (x < 0) {
        return v
      }
    }
    return (items[items.length - 1] as [T, number])[0]
  }
  const pick = <T>(items: Array<T>): T => items[int(0, items.length - 1)] as T
  return { rng, int, weighted, pick }
}
