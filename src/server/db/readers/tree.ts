import type { SessionMeta } from "./meta.ts"

/** The session tree under `rootId`: the root first, then breadth-first, parents before children. */
export function sessionTree(meta: Array<SessionMeta>, rootId: string): Array<string> {
  const kids = new Map<string, Array<string>>()
  for (const s of meta) {
    if (s.parent_id) {
      kids.set(s.parent_id, [...(kids.get(s.parent_id) ?? []), s.id])
    }
  }

  const ids: Array<string> = []
  const seen = new Set<string>([rootId])
  for (const queue = [rootId]; queue.length;) {
    const id = queue.shift() as string
    ids.push(id)
    for (const kid of kids.get(id) ?? []) {
      if (seen.has(kid)) {
        continue
      }
      seen.add(kid)
      queue.push(kid)
    }
  }
  return ids
}
