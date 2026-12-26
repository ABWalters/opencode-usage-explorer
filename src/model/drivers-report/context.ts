import { estimateTextTokens, estimateTokens } from "../tools/estimate.ts"
import type { Entry, Request } from "./types.ts"

/**
 * What one session's prompt is made of, request by request. The first request's prompt is the
 * measured starting context. Everything added later is estimated from its characters and stays
 * until a compaction. The part of a prompt that none of these explains is "unattributed".
 */

export const START = "starting context"
const REST = "unattributed"

type Part = {
  /** Where the tokens came from, for example `tool result: read`. */
  source: string
  tokens: number
}

/** The tokens each source adds after a request: what the model wrote and what its tools returned. */
function addedByRequest(request: Request): Array<Part> {
  return [
    { source: "assistant text", tokens: estimateTextTokens(request.textChars) },
    { source: "assistant reasoning", tokens: estimateTextTokens(request.reasoningChars) },
    ...request.tools.flatMap((tool) => [
      { source: `tool input: ${tool.name}`, tokens: estimateTokens(tool.inputChars) },
      { source: `tool result: ${tool.name}`, tokens: estimateTextTokens(tool.resultChars) },
    ]),
  ]
}

function entrySource(entry: Entry): string {
  switch (entry.type) {
    case "user":
      return "user message"
    case "synthetic":
      return entry.source === "" ? "notice" : `notice: ${entry.source}`
    case "system":
      return "system update"
    case "compaction":
      return "compaction summary"
    default:
      return "model switch"
  }
}

function addedByEntry(entry: Entry): Array<Part> {
  return [
    { source: entrySource(entry), tokens: estimateTextTokens(entry.chars) },
    ...entry.skills.map((skill) => ({
      source: `skill: ${skill.id}`,
      tokens: estimateTextTokens(skill.chars),
    })),
  ]
}

/** A `skill` call's result is the skill's text, so it is tracked under the skill's id. */
function skillParts(request: Request): Array<Part> {
  return addedByRequest(request).concat(
    request.tools.flatMap((tool) =>
      tool.skill === null
        ? []
        : [{ source: `skill: ${tool.skill}`, tokens: estimateTextTokens(tool.resultChars) }],
    ),
  )
}

type Composition = Map<string, number>

/** Tracks what is in one session's context as its items go by. */
export function createContext() {
  let start: number | undefined
  const live: Composition = new Map()
  const add = (parts: Array<Part>) => {
    for (const { source, tokens } of parts) {
      if (tokens > 0) {
        live.set(source, (live.get(source) ?? 0) + tokens)
      }
    }
  }
  return {
    entry(entry: Entry) {
      if (entry.type === "compaction") {
        live.clear()
      }
      add(addedByEntry(entry))
    },
    /**
     * The share of this request's prompt per source. Shares add up to 1. Estimates larger than
     * the prompt are scaled down. A `skill: <id>` share repeats tokens already counted under
     * `tool result: skill` or `user message`, so it is left out of the sum.
     * `coverage` is the estimated total over the prompt, before any scaling.
     */
    compose(prompt: number): { shares: Composition; coverage: number } {
      if (start === undefined) {
        start = prompt
        // The first prompt already holds what came before it. Skill shares repeat tokens, so stay.
        for (const source of live.keys()) {
          if (!source.startsWith("skill: ")) {
            live.delete(source)
          }
        }
      }
      const known: Composition = new Map([[START, Math.min(start, prompt)]])
      let total = known.get(START) ?? 0
      for (const [source, tokens] of live) {
        known.set(source, tokens)
        if (!source.startsWith("skill: ")) {
          total += tokens
        }
      }
      const scale = total > prompt ? prompt / total : 1
      const shares: Composition = new Map()
      for (const [source, tokens] of known) {
        shares.set(source, prompt === 0 ? 0 : (tokens * scale) / prompt)
      }
      shares.set(REST, prompt === 0 ? 0 : Math.max(0, prompt - total) / prompt)
      return { shares, coverage: prompt === 0 ? 0 : total / prompt }
    },
    request(request: Request) {
      add(skillParts(request))
    },
  }
}
