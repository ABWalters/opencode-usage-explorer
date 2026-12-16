import type {
  Capacity,
  CapacityRequest,
  ErrorReason,
  ProviderCapacity,
} from "../../wire/capacity.ts"
import { claudeProvider } from "./claude.ts"
import { codexProvider } from "./codex.ts"
import { record } from "./shared.ts"
import type { Provider } from "./shared.ts"
import { MINUTE } from "../../shared/time.ts"

/** The host's `ctx.integration.connection`. */
export type ConnectionApi = {
  active(integrationID: string): Promise<unknown>
  resolve(connection: unknown): Promise<unknown>
}

type CapacityOptions = {
  connection: ConnectionApi
  fetch?: typeof fetch
  now?: () => number
}

const CACHE_MS = MINUTE
const FORCE_GAP_MS = 10_000
const TIMEOUT_MS = 10_000

type Slot = {
  provider: Provider
  /** Only a successful read is kept, for the connection it was read with. */
  cached?: { id: string; expires: number; result: ProviderCapacity }
  /** The last upstream read, successful or not, for `force` to reuse within `FORCE_GAP_MS`. */
  last?: { id: string; at: number; result: ProviderCapacity }
  pending?: { id: string; promise: Promise<ProviderCapacity> }
}

/** Reads both providers' limits. Each provider is independent: one failing never blanks the other. */
export function createCapacity(opts: CapacityOptions) {
  const now = opts.now ?? Date.now
  const fetcher = opts.fetch ?? fetch
  const api = opts.connection
  const slots: Array<Slot> = [claudeProvider, codexProvider].map((provider) => ({ provider }))

  const failed = (provider: Provider, reason: ErrorReason): ProviderCapacity => ({
    id: provider.id,
    state: "error",
    reason,
  })

  async function load(provider: Provider, connection: unknown): Promise<ProviderCapacity> {
    let credential: unknown
    try {
      credential = await api.resolve(connection)
    } catch {
      return failed(provider, "failed")
    }
    if (credential === undefined || credential === null) {
      return { id: provider.id, state: "signed-out" }
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const fetched = await provider.fetch(record(credential), fetcher, controller.signal, now())
      if ("reason" in fetched) {
        return failed(provider, fetched.reason)
      }
      return { id: provider.id, state: "ok", windows: fetched.windows }
    } catch {
      return failed(provider, "failed")
    } finally {
      clearTimeout(timer)
    }
  }

  async function fetchUpstream(
    slot: Slot,
    id: string,
    connection: unknown,
  ): Promise<ProviderCapacity> {
    const at = now()
    const result = await load(slot.provider, connection)
    slot.last = { id, at, result }
    slot.cached = result.state === "ok" ? { id, expires: now() + CACHE_MS, result } : undefined
    return result
  }

  async function readOne(slot: Slot, force: boolean): Promise<ProviderCapacity> {
    const { provider } = slot
    let connection: unknown
    try {
      connection = await api.active(provider.integrationID)
    } catch {
      return failed(provider, "failed")
    }
    const id = record(connection)?.id
    if (typeof id !== "string" || id === "") {
      return { id: provider.id, state: "signed-out" }
    }

    const at = now()
    if (!force && slot.cached?.id === id && at < slot.cached.expires) {
      return slot.cached.result
    }
    if (force && slot.last?.id === id && at - slot.last.at < FORCE_GAP_MS) {
      return slot.last.result
    }
    if (slot.pending?.id === id) {
      return slot.pending.promise
    }

    const promise = fetchUpstream(slot, id, connection)
    slot.pending = { id, promise }
    try {
      return await promise
    } finally {
      if (slot.pending?.promise === promise) {
        slot.pending = undefined
      }
    }
  }

  return {
    read: async (input: CapacityRequest = {}): Promise<Capacity> => {
      const force = input.force === true
      const providers = await Promise.all(slots.map((slot) => readOne(slot, force)))
      return { now: now(), providers }
    },
  }
}
