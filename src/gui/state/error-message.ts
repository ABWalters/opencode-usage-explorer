/** The text of a failed request: an Error's message, or whatever was thrown, as text. */
export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))
