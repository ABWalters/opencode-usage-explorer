# Usage skips fork copies and negative tokens as OpenCode does, and keeps compaction

2026-12-16 · amended by [Usage counts exactly what OpenCode's stats count](2026-12-16-usage-matches-opencode-stats.md) · amended by [Model Cost adds verified API estimates; other cost views stay recorded](2026-12-26-model-cost-api-estimates.md) · spec [docs/specs/data.md](../specs/data.md)

## Decision

- A message counts once. In a forked session, the copies of earlier messages do not count. A
  message dated before its session's own start is a copy. This is the rule OpenCode's stats code
  uses.
- A negative token count counts as zero, as OpenCode's stats code does.
- Compaction messages still count. OpenCode's own stats read compaction usage from an event table.
  That table is written only when event persistence is on, and it is off by default. So OpenCode's
  stats omit compaction. This plugin keeps counting the compaction message rows.
- Cost is the cost OpenCode recorded for each message. The plugin does not estimate cost.

## Why

- A fork copies earlier messages into the new session. Counting the copies counts the same tokens
  twice.
- Matching OpenCode on fork copies and negative tokens keeps the plugin's totals in line with
  OpenCode's on the same data.
- Compaction is real usage with a real cost. Dropping it would hide that cost.

## Alternatives

- Match OpenCode exactly, including dropping compaction: hides real cost.
- Count fork copies: counts the same tokens twice.

## Trade-off

- Totals for compaction differ from OpenCode's own stats, which omit it. A user who compares the two
  will see a gap.
- A session's cost in OpenCode's session row can be higher than the sum of its messages. The session
  row holds title and other generation usage that has no time. No time-based view can show that
  part.
