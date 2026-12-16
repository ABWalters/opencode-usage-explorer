/** One server the preview lists: the machine behind it, its fixture and how it answers. */
export type ServerSpec = {
  /** The machine's hostname (also the server's display name). */
  host: string
  /** Loopback to the app's own server: listed first. */
  local: boolean
  /** Fixture seed; the default seed when omitted. */
  seed?: number
  /** Fixture session density; 1 when omitted. */
  scale?: number
  /** Every call rejects with `rpc.unavailable` and this message. */
  down?: string
}

export type Plan = {
  servers: Array<ServerSpec>
  /** Every answer waits this long (ms). */
  delay?: number
  /** No answer ever arrives. */
  never?: boolean
}

export type Scenario =
  | "populated"
  | "empty"
  | "loading"
  | "error"
  | "slow"
  | "two-machines"
  | "host-b-offline"

const hostA: ServerSpec = { host: "host-a", local: true }
const hostB: ServerSpec = { host: "host-b", local: false, seed: 20_261_122, scale: 0.6 }

/** What each scenario lists and how it answers. */
export const PLANS: Record<Scenario, Plan> = {
  populated: { servers: [hostA] },
  empty: { servers: [{ ...hostA, scale: 0 }] },
  loading: { servers: [hostA], never: true },
  error: { servers: [{ ...hostA, down: "fetch failed" }] },
  slow: { servers: [hostA], delay: 1500 },
  "two-machines": { servers: [hostA, hostB] },
  "host-b-offline": {
    servers: [hostA, { ...hostB, down: "no usage rpc" }],
  },
}
