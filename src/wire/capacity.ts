import * as z from "zod/mini"
import { list, num } from "./shared.ts"

export const ProviderId = z.enum(["claude", "codex"])
/** The two windows both providers enforce: a rolling five hours and a week. */
export const WindowKind = z.enum(["5h", "week"])
export const LimitWindow = z.object({
  kind: WindowKind,
  /** Share of the window used, 0 to 100. */
  used: num,
  /** When the window resets, ms. */
  resetsAt: num,
})
/** Why a provider has no numbers though it is signed in. */
export const ErrorReason = z.enum(["unsupported", "expired", "denied", "failed"])
export const ProviderCapacity = z.discriminatedUnion("state", [
  z.object({ id: ProviderId, state: z.literal("ok"), windows: list(LimitWindow, 4) }),
  z.object({ id: ProviderId, state: z.literal("signed-out") }),
  z.object({ id: ProviderId, state: z.literal("error"), reason: ErrorReason }),
])
export const CapacityRequest = z.object({ force: z.optional(z.boolean()) })
/** Both providers, Claude first. No credential or account identifier ever appears in it. */
export const Capacity = z.object({
  /** Server clock when answered, ms. */
  now: num,
  providers: list(ProviderCapacity, 4),
})

// Payload types, derived from the schemas above.
export type ProviderId = z.infer<typeof ProviderId>
export type WindowKind = z.infer<typeof WindowKind>
export type LimitWindow = z.infer<typeof LimitWindow>
export type ErrorReason = z.infer<typeof ErrorReason>
export type ProviderCapacity = z.infer<typeof ProviderCapacity>
export type Capacity = z.infer<typeof Capacity>
export type CapacityRequest = z.infer<typeof CapacityRequest>
