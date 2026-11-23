/** How long a server may take to answer one call before the GUI gives up on it. */
export const CALL_TIMEOUT_MS = 20_000
/** `info` is tiny; a server that cannot answer it in this time is not usable. */
export const PROBE_TIMEOUT_MS = 5_000

const seconds = (ms: number) => (ms >= 1000 ? `${ms / 1000} s` : `${ms} ms`)

/**
 * `work`, or a rejection after `ms`: a call over a dead connection never settles on its own, and
 * a view waiting on it would load forever. The late answer, if any, is ignored.
 */
export function withTimeout<T>(work: Promise<T>, ms: number, who: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${who} didn't answer within ${seconds(ms)}`)),
      ms,
    )
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}
