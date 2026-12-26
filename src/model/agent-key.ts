/** What a message with no agent counts under. */
export const UNKNOWN_AGENT = "unknown"

/** The entry that stands for every agent past the list bound. */
export const OTHER_AGENT = "other"

/** Parent-group identity for the synthetic overflow agent, distinct from a real agent named other. */
export const OTHER_AGENT_OVERFLOW_KEY = "other/__usage_explorer_overflow__"

/** Agent names in first-seen order: `indexOf` adds a name and answers its index into `names`. */
export function createAgentIndex() {
  const names: Array<string> = []
  const indexOf = (name: string) => {
    const known = names.indexOf(name)
    return known >= 0 ? known : names.push(name) - 1
  }
  return { names, indexOf }
}
