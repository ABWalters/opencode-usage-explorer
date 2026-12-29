import { TOKENS_PER_CALL } from "../tools/estimate.ts"
import { fitScale, promptRatioOf } from "../prompt-estimate.ts"
import type { Entry, Request } from "./types.ts"

/**
 * What one session's prompt is made of, request by request. The first request's prompt is the
 * measured starting context. Everything added later is estimated from its characters and stays
 * until a compaction. The part of a prompt that none of these explains is "unattributed".
 *
 * Every text part (messages, notices, skill text, what the model wrote and reasoned, tool inputs and
 * results) is priced at its provider's ratio (see `prompt-estimate.ts`). The only fixed tokens are the
 * per-call allowance of a tool input. A provider's tokenizer applies to the whole prompt, not only to
 * the messages, so the ratio is per provider for all of it.
 */

export const START = "starting context"
const REST = "unattributed"

type Part = {
  /** Where the tokens came from, for example `tool result: read`. */
  source: string
  /** Tokens already known: the per-call allowance of a tool input. */
  tokens: number
  /** Characters of prompt text, priced at the provider's ratio when the prompt is composed. */
  promptChars: number
}

const text = (source: string, promptChars: number): Part => ({ source, tokens: 0, promptChars })

/** The parts each request adds: what the model wrote and reasoned, and what its tools took and returned. */
function addedByRequest(request: Request): Array<Part> {
  return [
    text("assistant text", request.textChars),
    text("assistant reasoning", request.reasoningChars),
    ...request.tools.flatMap((tool): Array<Part> => [
      { source: `tool input: ${tool.name}`, tokens: TOKENS_PER_CALL, promptChars: tool.inputChars },
      text(`tool result: ${tool.name}`, tool.resultChars),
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
    text(entrySource(entry), entry.chars),
    ...entry.skills.map((skill) => text(`skill: ${skill.id}`, skill.chars)),
  ]
}

/** A `skill` call's result is the skill's text, so it is tracked under the skill's id. */
function skillParts(request: Request): Array<Part> {
  return addedByRequest(request).concat(
    request.tools.flatMap((tool): Array<Part> =>
      tool.skill === null ? [] : [text(`skill: ${tool.skill}`, tool.resultChars)],
    ),
  )
}

/** What one source holds: known tokens, and prompt characters still to be priced. */
type Live = { tokens: number; promptChars: number }
type Composition = Map<string, number>

/** Tracks what is in one session's context as its items go by. */
export function createContext() {
  let start: number | undefined
  const live = new Map<string, Live>()
  const add = (parts: Array<Part>) => {
    for (const { source, tokens, promptChars } of parts) {
      if (tokens > 0 || promptChars > 0) {
        const current = live.get(source) ?? { tokens: 0, promptChars: 0 }
        live.set(source, {
          tokens: current.tokens + tokens,
          promptChars: current.promptChars + promptChars,
        })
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
     * the prompt are scaled down, by the same rule `context` uses. A `skill: <id>` share repeats
     * tokens already counted under `tool result: skill` or `user message`, so it is left out of the
     * sum. `coverage` is the estimated total over the prompt, before any scaling. `provider` prices
     * the prompt text.
     */
    compose(prompt: number, provider: string): { shares: Composition; coverage: number } {
      if (start === undefined) {
        start = prompt
        // The first prompt already holds what came before it. Skill shares repeat tokens, so stay.
        for (const source of live.keys()) {
          if (!source.startsWith("skill: ")) {
            live.delete(source)
          }
        }
      }
      const ratio = promptRatioOf(provider)
      const tokensOf = ({ tokens, promptChars }: Live) =>
        tokens + Math.round(ratio * Math.max(0, promptChars))
      const known: Composition = new Map([[START, Math.min(start, prompt)]])
      let total = known.get(START) ?? 0
      for (const [source, entry] of live) {
        const tokens = tokensOf(entry)
        known.set(source, tokens)
        if (!source.startsWith("skill: ")) {
          total += tokens
        }
      }
      const scale = fitScale(total, prompt)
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
