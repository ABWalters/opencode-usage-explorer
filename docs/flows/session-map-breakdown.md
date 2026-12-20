# Persona flow: compare shares and find a session's usage

## Persona

A developer wants to compare model or agent shares, find a high-usage session
in the selected period, then understand its model, agent and cost mix.

## Flow

1. In Model, the developer activates a model or agent share segment or row;
   the linked table and strip cross-filter.
2. They switch Group by to Session; the map ranks sessions in the selected
   period and only draws sessions whose packed slots fit their titles.
3. They open a session tile. Its detail heading receives focus.
4. When a model or agent split exists, they inspect Breakdown and focus a row
   to compare linked model and agent totals. Cost drivers presents cost shares
   without filtering; cache hit rate is prominent.
5. Back or Escape returns focus to the invoking tile. Timeline retains its
   own day controls.

## Requirements

- [`usage.group-control`](../specs/group-by.md)
- [`usage.session-map-pack`](../specs/share-layout.md)
- [`usage.session-map-tile`](../specs/share-layout.md)
- [`usage.session-map-return`](../specs/share-layout.md)
- [`usage.share-strip`](../specs/share-layout.md)
- [`usage.session-breakdown`](../specs/session-detail.md)
- [`usage.session-breakdown-visible`](../specs/session-detail.md)
- [`usage.session-breakdown-cross`](../specs/session-detail.md)
