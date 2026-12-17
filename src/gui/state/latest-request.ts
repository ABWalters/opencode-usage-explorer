import { errorMessage } from "./error-message.ts"

/**
 * Keeps only the newest of several overlapping requests. A result or a failure reaches its callback
 * only while no newer request has started; `cancel` drops whatever is still in flight.
 */
export function createLatestRequest() {
  let seq = 0
  return {
    track<V>(request: Promise<V>, onValue: (value: V) => void, onError: (message: string) => void) {
      const id = ++seq
      request.then(
        (value) => {
          if (id === seq) {
            onValue(value)
          }
        },
        (error_: unknown) => {
          if (id === seq) {
            onError(errorMessage(error_))
          }
        },
      )
    },
    cancel() {
      seq++
    },
  }
}
