import { MINUTE } from "../shared/time.ts"

/**
 * The cache-miss rule, as a pure function over one session's requests in order. The CLI store
 * calls it when it loads a session, and saves each result as plain columns. Bump the version when
 * the rule changes, or when the counting SQL it reads changes (`db/usage-sql.ts`): a stored
 * result with another version is rebuilt.
 */
export const CACHE_RULES_VERSION = 2

/** The numbers in the rule. Reports echo them, so a reader knows what was counted. */
export const CACHE_RULE = {
  /** A gap from one request's start to the next one's start longer than this is idle. */
  idleGapMs: 5 * MINUTE,
  minPromptTokens: 10_000,
  minResentTokens: 10_000,
  minResentShare: 0.5,
} as const

/** A notice between two requests: something that changed the prompt or explains the next one. */
export type Notice = "compaction" | "model" | "instructions" | "user" | "subagent" | "background"

/** A usable request: a counted assistant message with tokens and a named model. */
export type Turn = {
  /** Request start, ms. */
  start: number
  /** `provider/id`. */
  model: string
  /** The model variant, or "" when none. */
  variant: string
  /** OpenCode's finish reason, or "" when none. */
  finish: string
  input: number
  cacheRead: number
  cacheWrite: number
}

export type Item =
  | { kind: "turn"; seq: number; turn: Turn }
  | { kind: "notice"; seq: number; notice: Notice }

export type MissReason = "prompt-changed" | "idle" | "unexplained"

type Trigger =
  | "first-request"
  | "no-prompt"
  | "user-message"
  | "message-to-subagent"
  | "subagent-finished"
  | "background-finished"
  | "instructions-changed"
  | "compaction"
  | "model-change"
  | "tool-loop"
  | "other"

export type Judgment = {
  seq: number
  /** Input, cache read and cache write together. */
  prompt: number
  /** Re-sent tokens: the comparable prompt minus the cache read, never below zero. 0 if not judged. */
  resent: number
  miss: boolean
  /** Set only for a miss. */
  reason: MissReason | null
  trigger: Trigger
}

const promptOf = (t: Pick<Turn, "input" | "cacheRead" | "cacheWrite">) =>
  t.input + t.cacheRead + t.cacheWrite

/**
 * Judges every turn of one session. `items` are in sequence order and hold the usable turns and
 * the notices. `child` is true for a subagent session. Returns one judgment per turn, in order.
 *
 * A turn with no prompt tokens at all is not compared. It is not judged, and it does not become
 * the previous turn: an empty request would otherwise hide the miss of the request after it.
 * Notices before it still explain the next judged turn.
 */
export function judgeSession(items: Array<Item>, child: boolean): Array<Judgment> {
  const judgments: Array<Judgment> = []
  let previous: Turn | undefined
  let notices: Array<Notice> = []
  for (const item of items) {
    if (item.kind === "notice") {
      notices.push(item.notice)
      continue
    }
    if (promptOf(item.turn) === 0) {
      judgments.push({
        seq: item.seq,
        prompt: 0,
        resent: 0,
        miss: false,
        reason: null,
        trigger: "no-prompt",
      })
      continue
    }
    judgments.push(judgeTurn(previous, item.turn, notices, child, item.seq))
    previous = item.turn
    notices = []
  }
  return judgments
}

function judgeTurn(
  previous: Turn | undefined,
  turn: Turn,
  notices: Array<Notice>,
  child: boolean,
  seq: number,
): Judgment {
  const prompt = promptOf(turn)
  if (!previous) {
    return { seq, prompt, resent: 0, miss: false, reason: null, trigger: "first-request" }
  }
  const modelChanged = previous.model !== turn.model || previous.variant !== turn.variant
  const comparable = Math.min(prompt, promptOf(previous))
  const resent = Math.max(0, comparable - turn.cacheRead)
  const trigger = triggerOf(previous, turn, notices, child, modelChanged)
  const miss =
    comparable >= CACHE_RULE.minPromptTokens &&
    resent >= CACHE_RULE.minResentTokens &&
    resent >= CACHE_RULE.minResentShare * comparable
  if (!miss) {
    return { seq, prompt, resent, miss: false, reason: null, trigger }
  }
  return {
    seq,
    prompt,
    resent,
    miss,
    reason: reasonOf(previous, turn, notices, modelChanged),
    trigger,
  }
}

/** First match wins. The order matches the reason table in the cache spec. */
function reasonOf(
  previous: Turn,
  turn: Turn,
  notices: Array<Notice>,
  modelChanged: boolean,
): MissReason {
  if (notices.includes("compaction") || modelChanged || notices.includes("model")) {
    return "prompt-changed"
  }
  if (turn.start - previous.start > CACHE_RULE.idleGapMs) {
    return "idle"
  }
  if (notices.includes("instructions")) {
    return "prompt-changed"
  }
  return "unexplained"
}

/** The first event that explains the request, in the order the spec lists them. */
function triggerOf(
  previous: Turn,
  turn: Turn,
  notices: Array<Notice>,
  child: boolean,
  modelChanged: boolean,
): Trigger {
  if (notices.includes("compaction")) {
    return "compaction"
  }
  if (modelChanged || notices.includes("model")) {
    return "model-change"
  }
  if (notices.includes("instructions")) {
    return "instructions-changed"
  }
  if (notices.includes("subagent")) {
    return "subagent-finished"
  }
  if (notices.includes("background")) {
    return "background-finished"
  }
  if (notices.includes("user")) {
    return child ? "message-to-subagent" : "user-message"
  }
  if (previous.finish === "tool-calls") {
    return "tool-loop"
  }
  return "other"
}
