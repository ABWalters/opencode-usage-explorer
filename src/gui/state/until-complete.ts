import { RETRY_MS } from "../../pacing.ts"

/** The longest pause between two retries. */
export const MAX_PAUSE = 10_000

export type RetryOptions = { delay?: number }

/**
 * Asks again while a load comes back partial (`complete: false`): the server keeps the newest data
 * and its background indexer fills in older days. Asks until the answer is whole; there is no retry
 * cap, so a long history is never cut short. `settle` is called with each settled load. `stop` drops a pending retry, and `reset` also
 * starts the pause over: call it when what is asked for changes. A slow answer (a cold disk on the
 * server) waits twice as long as it took, up to `MAX_PAUSE`, so the server's thread is never busy
 * more than a third of the time on our account.
 */
export function createRetry(again: () => void, o: RetryOptions = {}) {
  const { delay = RETRY_MS } = o
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  return {
    settle(complete: boolean, tookMs = 0) {
      stop()
      if (complete) return
      timer = setTimeout(
        () => {
          timer = undefined
          again()
        },
        Math.min(MAX_PAUSE, Math.max(delay, 2 * tookMs)),
      )
    },
    stop,
    reset: stop,
  }
}
