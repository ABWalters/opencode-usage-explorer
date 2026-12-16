import type { UnitInfo } from "../../../model/dataset.ts"
import type { SessionMeta } from "./meta.ts"
import { sessionTree } from "./tree.ts"
import { titleOf } from "../../../model/session-title.ts"

/**
 * The root's tree as units, root first, parents before children, each one's depth its parent's
 * plus one. `ids` is the same order, for the SQL that reads the tree's messages.
 */
export function treeUnits(
  meta: Array<SessionMeta>,
  rootId: string,
): { ids: Array<string>; units: Array<UnitInfo> } {
  const byId = new Map(meta.map((s) => [s.id, s]))
  const ids = sessionTree(meta, rootId)
  const depth = new Map<string, number>([[rootId, 0]])
  for (const id of ids.slice(1)) {
    depth.set(id, (depth.get((byId.get(id) as SessionMeta).parent_id ?? "") ?? 0) + 1)
  }
  const unitOf = new Map(ids.map((id, i) => [id, i]))
  const units = ids.map((id): UnitInfo => {
    const s = byId.get(id) as SessionMeta
    return {
      s: 0,
      id,
      title: titleOf(s.title),
      agent: s.agent || "",
      depth: depth.get(id) as number,
      parent: unitOf.get(s.parent_id ?? "") ?? -1,
      created: s.created ?? 0,
    }
  })
  return { ids, units }
}
