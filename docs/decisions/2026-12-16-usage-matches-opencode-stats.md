# Usage counts exactly what OpenCode's stats count

2026-12-16 · amends [Usage skips fork copies and negative tokens as OpenCode does, and keeps compaction](2026-12-16-what-counts-as-usage.md) · spec [docs/specs/data.md](../specs/data.md)

## Decision

- Only assistant messages count as usage. Compaction message rows no longer count. OpenCode's own
  stats leave them out, so the plugin now does too. This is the one part of the earlier record that
  changes.
- Unchanged: a fork's copies of earlier messages count once, and a negative token count is zero.
  Cost is the cost OpenCode recorded for each message.
- A session's detail still shows how many compactions it had. That is a count of events, not usage.

## Why

- Totals then match OpenCode's stats on the same data. A user who compares the two sees no gap.
- One rule is simpler to state and test than "OpenCode, except compaction".

## Alternatives

- Keep compaction rows: shows more real cost, but differs from OpenCode.

## Trade-off

- Compaction usage is not in any total, so these totals can be lower than the real bill.
- The title and other generation usage held only in a session row stays out, as before.
