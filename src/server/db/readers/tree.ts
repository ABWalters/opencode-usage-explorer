/** Only the two fields the walk reads, so the plugin's sessions and the store's can both pass. */
type Link = { id: string; parent_id: string | null }

/** The session tree under `rootId`: the root first, then breadth-first, parents before children. */
export function sessionTree(meta: Array<Link>, rootId: string): Array<string> {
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
