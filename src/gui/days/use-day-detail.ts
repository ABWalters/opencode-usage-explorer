import { createMemo } from "solid-js"
import type { Accessor } from "solid-js"
import type { Day, SessionDay, SessionDayRequest } from "../../wire/session.ts"
import type { ModelInfo } from "../../wire/shared.ts"
import { createGate, createLoad, FIRST_LOAD } from "../state/load.ts"

const sameJson = <T>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b)

/** A loaded day, tagged with what it was asked for, so a late answer for another day is ignored. */
type Loaded = { id: string; start: number; day: SessionDay }

/**
 * One day of the selected session, loaded when the day is active. `ready` is that day's detail once
 * it has arrived for the day on screen, and nothing before: a previous day's detail never shows.
 */
export function createDayDetail(opts: {
  id: Accessor<string>
  models: Accessor<Array<ModelInfo>>
  day: Accessor<Day | undefined>
  load: (req: SessionDayRequest) => Promise<SessionDay>
}) {
  const key = createMemo<SessionDayRequest | undefined>(
    () => {
      const d = opts.day()
      return d?.active
        ? { id: opts.id(), models: opts.models().map((m) => m.key), from: d.start, to: d.end }
        : undefined
    },
    undefined,
    { equals: sameJson },
  )
  const load = createLoad(key, (req) =>
    opts.load(req).then((day): Loaded => ({ id: req.id, start: req.from, day })),
  )
  const ready = (): SessionDay | undefined => {
    const got = load.data()
    const d = opts.day()
    return got && d && got.id === opts.id() && got.start === d.start ? got.day : undefined
  }
  const waiting = () => !!key() && !ready()
  return {
    ready,
    skeleton: createGate(() => waiting() && !load.error(), FIRST_LOAD),
    error: () => (ready() ? undefined : load.error()),
    retry: load.retry,
  }
}
