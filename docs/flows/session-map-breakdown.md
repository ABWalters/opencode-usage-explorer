# Persona flow: find a session's usage

## Persona

A developer checking a specific day's activity wants to find the sessions
behind its usage and understand the selected session's model and agent mix.

## Flow

1. The developer switches Group by to Session.
2. They select a day from the strip; the map shows that day's sessions and
   shows an unrepresented remainder only when it exceeds 0.5% of the day's
   total.
3. They open a session from its list row or map block.
4. When a model or agent split exists, they inspect Breakdown and focus a row
   to compare the linked model and agent totals. With one model and one agent,
   Breakdown is disabled and Cost drivers opens first.

## Requirements

- [`usage.group-control`](../specs/group-by.md)
- [`usage.session-strip`](../specs/group-by.md)
- [`usage.session-map`](../specs/group-by.md)
- [`usage.session-map-day`](../specs/group-by.md)
- [`usage.session-breakdown`](../specs/session-detail.md)
- [`usage.session-breakdown-visible`](../specs/session-detail.md)
- [`usage.session-breakdown-cross`](../specs/session-detail.md)
