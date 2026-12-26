import type { Slice } from "../wire/totals.ts"

/** What the figures are grouped by. */
export type GroupBy = "model" | "session"

/** The control's choices, in order. Model is where the panel opens. */
export const GROUPS: Array<GroupBy> = ["model", "session"]
export const DEFAULT_GROUP: GroupBy = "model"

/** A row's agent or model index: what the By agent and By model tables total by. */
export const agentOf = (r: Slice) => r.a
export const modelIndexOf = (r: Slice) => r.m
