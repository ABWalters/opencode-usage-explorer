/** Plan limits as the server part answers and the GUI draws them. Re-exported by `types.ts`. */

import type * as z from "zod/mini"
import type * as w from "./wire/capacity.ts"

export type ProviderId = z.infer<typeof w.ProviderId>
export type WindowKind = z.infer<typeof w.WindowKind>
export type LimitWindow = z.infer<typeof w.LimitWindow>
export type ErrorReason = z.infer<typeof w.ErrorReason>
export type ProviderCapacity = z.infer<typeof w.ProviderCapacity>
export type Capacity = z.infer<typeof w.Capacity>
export type CapacityRequest = z.infer<typeof w.CapacityRequest>
