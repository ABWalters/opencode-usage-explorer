import { UsageArgumentError } from "./period.ts"
import { EVENT_TYPES } from "../model/events.ts"
import type { EventType, TextMode } from "../model/events.ts"
import { scan, text } from "./store-args.ts"
import { reportOptions } from "./usage-args.ts"
import type { ReportOptions } from "./usage-args.ts"

const EVENTS_FLAGS: ReadonlySet<string> = new Set([
  "--last",
  "--this-week",
  "--from",
  "--to",
  "--all",
  "--tz",
  "--database",
  "--no-sync",
  "--include-temp",
  "--session",
  "--type",
  "--agent",
  "--text",
  "--full-text",
  "--turns",
  "--model",
  "--variant",
  "--changed",
])

export type EventsArgs = ReportOptions & {
  /** A session ID: only the tree that holds it is reported. */
  session: string | undefined
  /** The event types to report; every type when undefined. */
  types: ReadonlySet<EventType> | undefined
  agent: string | undefined
  text: TextMode
  /** One row per turn (a user message and its work) instead of one row per event. */
  turns: boolean
  /** Turns only: the primary model (`provider/model`), the primary effort, and changed files only. */
  model: string | undefined
  variant: string | undefined
  changed: boolean
}

const isEventType = (value: string): value is EventType =>
  EVENT_TYPES.some((name) => name === value)

/** `--type` takes a comma-separated list of event types. */
function parseTypes(value: string | undefined): ReadonlySet<EventType> | undefined {
  if (value === undefined) {
    return undefined
  }
  const names = value.split(",")
  const types = names.filter(isEventType)
  if (types.length !== names.length) {
    throw new UsageArgumentError(`--type must be a list of ${EVENT_TYPES.join(", ")}.`)
  }
  return new Set(types)
}

/**
 * The arguments of `events`. `--text` adds the text of messages, commands, paths and errors,
 * clipped; `--full-text` adds it whole, up to the reader's cap, and implies `--text`.
 */
export function parseEventsArgs(args: Array<string>): EventsArgs {
  const flags = scan(args, EVENTS_FLAGS)
  const full = flags.has("--full-text")
  const turns = flags.has("--turns")
  const turnOnly = ["--model", "--variant", "--changed"].filter((flag) => flags.has(flag))
  if (turns && ["--type", "--agent", "--text", "--full-text"].some((f) => flags.has(f))) {
    throw new UsageArgumentError(
      "--turns gives one row per user message, so it does not take --type, --agent or text flags.",
    )
  }
  if (!turns && turnOnly.length > 0) {
    throw new UsageArgumentError(`${turnOnly[0]} filters turns: add --turns.`)
  }
  const model = text(flags, "--model")
  if (model !== undefined && !model.includes("/")) {
    throw new UsageArgumentError("--model needs provider/model, for example anthropic/opus.")
  }
  return {
    ...reportOptions(flags, false),
    session: text(flags, "--session"),
    types: parseTypes(text(flags, "--type")),
    agent: text(flags, "--agent"),
    text: full ? "full" : flags.has("--text") ? "clipped" : "off",
    turns,
    model,
    variant: text(flags, "--variant"),
    changed: flags.has("--changed"),
  }
}
