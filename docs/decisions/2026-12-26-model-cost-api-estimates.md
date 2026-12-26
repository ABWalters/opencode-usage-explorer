# Model Cost adds verified API estimates; other cost views stay recorded

2026-12-26 · amends [Usage skips fork copies and negative tokens as OpenCode does, and keeps compaction](2026-12-16-what-counts-as-usage.md) · spec [docs/specs/index.md](../specs/index.md) · design [docs/plans/2026-12-21-model-api-cost-cells.md](../plans/2026-12-21-model-api-cost-cells.md)

## Decision

- Recorded cost is still the cost OpenCode recorded for each message.
- The Model view's Cost column adds a verified API-equivalent estimate to the recorded cost of a
  model. Its rank, shares, hero and footer use the same amounts. The amount carries an asterisk and
  a disclosure that it is not a charge.
- The daily chart, By agent, Session Breakdown and the standalone exact report, CLI and JSON show
  recorded cost only. A session's hero caption keeps its separate, labelled estimate.
- Estimates are opt-in (`fillApiPricing`) and count only verified subscription messages that have a
  usable rate. Pending, failed or disabled pricing falls back to recorded cost.

## Why

- Subscription messages are recorded at $0. Without an estimate, the Model view cannot compare
  models by what they would cost at API rates.
- Keeping the chart, By agent and Session Breakdown recorded means their totals still match
  OpenCode's own data.

## Alternatives

- Fill recorded cost: changes what OpenCode recorded, so the amounts can no longer be checked
  against the source.
- Estimate in every view: mixes two bases in one chart and in the agent comparison.
- Show estimates only in a separate panel: hides the comparison the Model view is meant to make.

## Trade-off

- Model Cost totals are not the recorded totals shown elsewhere. The asterisk and disclosure make
  the difference visible.
- OpenCode records no cache-write tokens for OpenAI messages, and GPT-5.6 and newer models charge
  for cache writes. Estimates for those models may be low. The Cost info popover says so. The local
  data cannot show how many writes went unrecorded, so the size of the gap is unknown.
