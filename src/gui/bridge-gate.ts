export type HostBridge = { postMessage: (value: unknown) => void }
export type HostMessage = { type: string; id?: string; value?: unknown; error?: string }

type EventWindow = {
  opencode?: HostBridge
  addEventListener: (type: string, listener: (event: Event) => void) => void
  removeEventListener: (type: string, listener: (event: Event) => void) => void
}

type Timer = ReturnType<typeof setTimeout> | number

/** A host message: an object with a string `type`. */
const isHostMessage = (value: unknown): value is HostMessage =>
  typeof value === "object" && value !== null && "type" in value && typeof value.type === "string"

type GateOptions = {
  onReady: (bridge: HostBridge, queued: Array<HostMessage>) => void
  onMessage: (message: HostMessage) => void
  onUnavailable: () => void
  now?: () => number
  pollMs?: number
  timeoutMs?: number
  schedule?: (run: () => void, delay: number) => Timer
  cancelSchedule?: (timer: Timer) => void
}

/** Listen before polling for the host bridge, because the host can message during injection. */
export function createBridgeGate(target: EventWindow, options: GateOptions) {
  const now = options.now ?? Date.now
  const schedule = options.schedule ?? setTimeout
  const cancelSchedule = options.cancelSchedule ?? clearTimeout
  const deadline = now() + (options.timeoutMs ?? 3000)
  const queued: Array<HostMessage> = []
  let ready = false
  let stopped = false
  let timer: Timer | undefined

  const receive = (event: Event) => {
    if (stopped) {
      return
    }
    const message: unknown = "detail" in event ? event.detail : undefined
    if (!isHostMessage(message)) {
      return
    }
    if (ready) {
      options.onMessage(message)
    } else if (queued.length < 32) {
      queued.push(message)
    }
  }

  const stop = () => {
    if (stopped) {
      return
    }
    stopped = true
    if (timer !== undefined) {
      cancelSchedule(timer)
    }
    target.removeEventListener("opencode:message", receive)
    queued.length = 0
  }

  const check = () => {
    if (stopped) {
      return
    }
    const bridge = target.opencode
    if (bridge && typeof bridge.postMessage === "function") {
      ready = true
      options.onReady(bridge, queued.splice(0))
      return
    }
    if (now() >= deadline) {
      stop()
      options.onUnavailable()
      return
    }
    timer = schedule(check, options.pollMs ?? 25)
  }

  target.addEventListener("opencode:message", receive)
  check()
  return stop
}
