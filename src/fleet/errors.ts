/** The text of a rejection: the host rejects with plain `{ type, message }` objects, not Errors. */
export function reasonOf(error: unknown): string {
  if (typeof error === "string") {
    return error
  }
  if (typeof error === "object" && error !== null) {
    const { message, type } = error as { message?: unknown; type?: unknown }
    if (typeof message === "string" && message) {
      return message
    }
    if (typeof type === "string") {
      return type
    }
  }
  return String(error)
}

/** The host's answer for a method the server does not have: an older server without `info`. */
export const isMethodNotFound = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  (error as { type?: unknown }).type === "rpc.method_not_found"
