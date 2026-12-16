# Every read is live and covers at most 30 days

2026-12-16 · supersedes [Live reads and a closed-day cache replace the rollup](2026-12-16-live-reads-closed-day-cache.md) · spec [docs/specs/data.md](../specs/data.md)

## Decision

- Every read goes straight to OpenCode's database, in the Worker. There is no cache of any kind
  on the server: no rollup, no closed-day files, no `cache` option, no `warming` error.
- Every data call that scans messages (`totals` and `sessions`) takes a time range of at most
  30 days. A larger range is rejected with one clear error. The limit is `MAX_WINDOW_DAYS`.
- The panel offers only periods of at most 30 days: Last 24 hours, Last 7 days, Last 30 days,
  Today and This week (each calendar period can be stepped back). The default is Last 7 days.
  There is no "all", no long range, no calendar month (it can be 31 days), and no year heatmap.
- A call that reads one session by id (`session`, `sessionDay`, `toolCalls`, `toolCallList`) is
  limited by that session, not by time.
- The GUI keeps the data it fetched in memory while the panel is open. Nothing else is kept, and
  nothing is stored on disk.

## Why

- Features serve fast live reads. A bounded window keeps every query cheap, whatever the history
  size, so no derived data is needed and none can go stale.
- A cache brought a second store to keep correct: check values, damaged files, a first-fill state
  and a partial answer.

## Alternatives

- Closed-day cache: fast for long ranges, but it costs code, a disk folder and a warming state.
- A longer cap (90 days): reads grow with the cap; 30 days is the length of the longest period
  people use here.

## Trade-off

- The year heatmap and "This month" are gone. History older than 30 days is reachable only by
  stepping a calendar day or week back, and one session's detail.
- Each period change is a new read, not a switch over data already loaded.
