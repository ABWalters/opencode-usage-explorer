# Token usage: labelled unit toggle, and a plan limits ring in the header

2026-12-09 · spec [docs/specs/index.md](../specs/index.md), [docs/specs/totals.md](../specs/totals.md), [docs/specs/plan-limits.md](../specs/plan-limits.md)

## Decision

- The unit control (tokens or cost) is a labelled toggle right of the period pill in the hero. It shows the current unit's symbol and word, and one click switches to the other.
- The plan limits ring sits at the right edge of the header. It replaces the plan limits pill and its expandable strip. Hover or focus shows a tooltip; a click opens a popover with every window and a refresh action. Escape or a click outside closes the popover, and focus returns to the ring after Escape.
- The popover's open state is not stored; it closes each time the panel is reopened.
- One threshold rule for the ring and the popover bars: neutral below 80% used, amber from 80%, red with a "!" at 100%.

## Why

- A dropdown after the number would move the number as its label changes, and it adds a menu for a two-value choice.
- The ring is one fixed, small, always-visible indicator in the header's corner. The strip pushed content down, and its open state had to be stored.
- The popover needs no stored state: it is opened on demand and reads the limits already held.
- The same thresholds in the ring and the bars mean one amber or red means the same thing everywhere.

## Alternatives

- **Unit dropdown after the number** (Tokens / Dollars menu): dropped. It moved the number and added a menu for two values.
- **Keep the pill and strip**: dropped. They took vertical space and needed a stored open state.

## Trade-off

- The ring shows only the tightest window. The full list is one click away in the popover, not on the header.
- Hover-only details are not reachable by touch; the click popover covers that case.
