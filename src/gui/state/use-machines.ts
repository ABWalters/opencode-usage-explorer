import { createSignal } from "solid-js"
import type { Machine } from "../../fleet/types.ts"

/** The machines the host lists, probed on demand. A probe that finishes after a newer one is dropped. */
export function useMachines(list: () => Promise<Array<Machine>>) {
  const [machines, setMachines] = createSignal<Array<Machine>>([])
  let seq = 0
  return {
    machines,
    probe: () => {
      const id = ++seq
      list()
        .then((value) => {
          if (id === seq) {
            setMachines(value)
          }
        })
        // A failed probe keeps the machines already shown.
        .catch(() => undefined)
    },
    cancel: () => seq++,
  }
}
