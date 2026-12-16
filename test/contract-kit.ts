import { expect } from "bun:test"
import { TokenUsageRPC } from "../src/wire/contract.ts"

type Methods = typeof TokenUsageRPC.methods

/** The most bytes any one response may take (the contract's target, checked on real-shaped data). */
export const RESPONSE_MAX_BYTES = 100_000

/**
 * Checks `value` against a method's output schema the way the host does (`~standard.validate`),
 * and returns it. A handler that sends a key the schema omits fails here too: `z.object` strips it.
 */
export function validOutput<K extends keyof Methods>(method: K, value: unknown) {
  const result = TokenUsageRPC.methods[method].output["~standard"].validate(value)
  if (result instanceof Promise) {
    throw new Error("async schema")
  }
  expect(result.issues ?? []).toEqual([])
  return (result as { value: unknown }).value
}

/** Checks the input the GUI sends against a method's input schema. */
export function validInput<K extends keyof Methods>(method: K, value: unknown) {
  const result = TokenUsageRPC.methods[method].input["~standard"].validate(value)
  if (result instanceof Promise) {
    throw new Error("async schema")
  }
  expect(result.issues ?? []).toEqual([])
}

/** The JSON size of a response, as it goes over the wire. */
export const bytesOf = (value: unknown) => JSON.stringify(value).length
