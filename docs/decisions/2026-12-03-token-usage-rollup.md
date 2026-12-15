# token-usage reads a persistent rollup, and its RPC returns bounded, on-demand payloads

2026-12-03 · superseded by [Live reads and a closed-day cache replace the rollup](2026-12-16-live-reads-closed-day-cache.md)

## Decision

- The server part keeps a sidecar SQLite cache of usage per 15-minute quarter, session and model
  (`$XDG_CACHE_HOME/opencode/token-usage/rollup-<hash>.db`, or in memory when that cannot be
  written). History older than 48 h is aggregated from `opencode.db` once, newest first, a bounded
  slice per request; the last 48 h are always read live. `totals` and `sessions` read the rollup.
  A response says `complete: false` while older history is still being indexed, and the GUI asks
  again (after 600 ms or twice the last answer's time, each request indexing for about 250 ms) until it is true. Two processes may
  share the file: a chunk commits only if the stored interval is the one it was planned against.
- No RPC returns message-level or call-level rows. `session` and `sessionDay` return the
  aggregated summary of a session (and of one day of it); `toolCalls` returns totals per tool and
  group; `toolCallList` returns one ranked page of at most 50 calls. Every list in a response has
  an explicit maximum in the Zod schema.
- The cache is derived data: a version change or a mismatch of the rolled period's message
  fingerprint (count and sum of times) drops it and it is rebuilt. It is never migrated.

## Why

- On a remote server with a large database the old `totals` scanned 400 days on every
  60-second refresh: under a second warm, tens of seconds with a cold page cache, over the 20 s call timeout.
  `bun:sqlite` is synchronous, so each scan also blocked the OpenCode server's thread.
- Token and cost sit after the large `content` in each message's JSON and no column or index
  holds them, so scanning cannot be made cheap; scanning once can.
- The session and tool-call responses were large for the largest tree.

## Alternatives

- In-memory aggregates only: the same scan on every server restart or plugin reload.
- A worker thread for the scan: keeps the server responsive but not the cold-cache time.
- Schema changes or triggers in `opencode.db`: not ours to change.

## Trade-off

- The plugin now writes a cache file, so "no usage data is kept" no longer holds; it holds
  aggregates only, no message content.
- Edits to messages older than 48 h that keep the message fingerprint are not noticed until the cache is
  rebuilt. Deleting or importing messages in the rolled period is noticed and rebuilds it.
- The first view of a cold history fills in over several refreshes.
