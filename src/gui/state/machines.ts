import type { Machine } from "../../fleet/types.ts"

/**
 * The server to show: `chosen` while it is listed, or while nothing is listed yet (the machines
 * have not been probed), else `fallback`, the local server.
 */
export function pickServer(
  chosen: string | undefined,
  machines: ReadonlyArray<Machine>,
  fallback: string | undefined,
): string | undefined {
  const kept =
    chosen !== undefined && (machines.length === 0 || machines.some((m) => m.server === chosen))
  return kept ? chosen : fallback
}
