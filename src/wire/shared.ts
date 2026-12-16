import * as z from "zod/mini"
import { windowProblem } from "../shared/time.ts"

/** An array with an explicit upper bound: no RPC returns an unbounded list. */
export const list = <T extends z.ZodMiniType>(item: T, max: number) =>
  z.array(item).check(z.maxLength(max))

export const num = z.number()
export const str = z.string()

/** Price per million tokens: input, output, cache read, cache write. */
export const Rate = z.tuple([num, num, num, num])

export const ModelInfo = z.object({
  /** "provider/id". Variants (high, default…) are folded together. */
  key: str,
  provider: str,
  id: str,
  /** OpenCode's listed rate, when it has one. */
  rate: z.optional(Rate),
})

/** The most distinct models one response lists. */
export const MODELS_MAX = 200
export const modelKeys = list(str, MODELS_MAX)

// Payload types, derived from the schemas above.
export type Rate = z.infer<typeof Rate>
export type ModelInfo = z.infer<typeof ModelInfo>

type Window = { from: number; to: number }

/** A check for a request with `from` and `to`: the range must be at most `MAX_WINDOW_DAYS`. */
export const withinWindow = z.refine<Window>((r) => windowProblem(r.from, r.to) === undefined, {
  error: (issue) => {
    const r = issue.input as Window
    return windowProblem(r.from, r.to) ?? "Invalid time range."
  },
})
