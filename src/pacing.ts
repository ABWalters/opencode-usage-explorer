/**
 * How the server and the GUI share the cost of indexing history. Each partial answer costs the
 * server one budget of its single thread; the GUI waits more than twice that before asking again,
 * so while it indexes the server is busy under a third of the time per open view.
 */

/** Work the background indexer does per slice before it yields to requests. */
export const BUDGET_MS = 150
/** How long the GUI waits before asking again while a response is `complete: false`. */
export const RETRY_MS = 2_500
