# Live reads and a closed-day cache replace the rollup

2026-12-16 · supersedes [token-usage reads a persistent rollup, and its RPC returns bounded, on-demand payloads](2026-12-03-token-usage-rollup.md) · superseded by [Every read is live and covers at most 30 days](2026-12-16-live-reads-capped-at-30-days.md) · spec [docs/specs/data.md](../specs/data.md)

## Decision

- The plugin no longer keeps a rollup database or a background indexer. Each request reads
  OpenCode's database directly. All database reads run in one Bun Worker, so a slow read does not
  block the OpenCode server.
- The live window is the current UTC day and the two days before it. These days are always read
  live.
- Each older, finished UTC day is cached in one JSON file. The file holds usage per 15-minute
  slice, session and model. It holds no message text, titles or tool input. The path is
  `$XDG_CACHE_HOME/opencode/usage-explorer/v1/<hash>/<YYYY-MM-DD>.json`, where `<hash>` is the
  first 10 hex characters of a hash of the database path.
- Before a cached day is used, its check value (message count and the sum of message times) is
  compared with a fresh read. A mismatch reads that day again.
- A request gets its full answer, or a `warming` error with progress while older days fill in,
  newest first. There is no `complete` flag, and the GUI does not poll again. Retry or the next
  refresh asks again.
- Cache files are derived data. A missing, unreadable or malformed file counts as missing. Writes go
  to a temporary file, then a rename. Deleting the folder is always safe.
- Two options set the behaviour: `database` (the file to read) and `cache` (default `true`).
  `cache: false` reads everything live and writes nothing.
- The rule that no RPC returns message-level rows, and that every list has a limit, still stands.

## Why

- The rollup was a second database with its own schema, fingerprint and resets. Its partial
  answers forced the GUI to poll. A fingerprint mismatch wiped all of it.
- Live reads are fast for recent days. Totals over all history took seconds on a cold disk, and the
  time grows with history. A cache of closed days fixes that and nothing else.
- Closed days never change in normal use. A cache of them is safe to check and to delete.
- A cold read on the main thread blocked the OpenCode server for several seconds. A Worker keeps
  the main thread free.

## Alternatives

- No cache: simplest, but all-history Totals keeps slowing down, and a cold read can pass the
  20-second call timeout.
- OpenCode's own API: it has no usage by time bucket today. Its session endpoint gives whole-session
  totals only.
- A cache table in `opencode.db`: it would write into OpenCode's own database.
- Keep the rollup and fix its bugs: keeps the most code, and the partial answers and the fingerprint
  reset stay.

## Trade-off

- The plugin writes files to disk again. They hold aggregates only.
- An edit that changes a message's tokens, but keeps its count and times, is not seen in a cached
  day. Deleting the folder or setting `cache: false` clears it.
- On a slow disk, a first fill of a long history shows `warming` for a while.
- If a Worker cannot start inside OpenCode Desktop, the fallback reads one day per step on the main
  thread, with a pause between days. This is not tested yet. Its spike comes first in the work.
