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

## Flow: compare tool contributions and inspect calls

Goal: Find which tools contribute to a session tree's time or estimated result size, then inspect
the calls or failures that explain it.

### Main success scenario

1. The developer opens the Tool calls tab and compares ordinary tool contributions by Tokens,
   Time, and Calls. [usage.calls-metric] [usage.calls-matrix]
2. They select a tool and inspect its grouped calls.
   [usage.calls-matrix-select] [usage.calls-scoped-views] [usage.calls-levels]
3. They switch to Ranked calls and inspect individual calls while retaining the selected scope.
   [usage.calls-scoped-views] [usage.calls-ranked-list]
4. They open a call to inspect its full command, duration, and result size. [usage.calls-row-expand]

### Extensions

2a. When a group has more calls than its preview, the developer opens all calls in that group.
    [usage.calls-ranked-list]
3a. When they want only unsuccessful calls, the developer selects Failed only.
    [usage.calls-failed-only]
4a. When the session tree has a subagent dispatch, the developer reads child model usage apart
    from ordinary tool contributions. [usage.calls-subagent-section] [usage.calls-subagent-figures]

[usage.calls-failed-only]: ../specs/tool-calls.md#requirement-failed-call-filter-usagecalls-failed-only
[usage.calls-levels]: ../specs/tool-calls.md#requirement-breakdown-levels-usagecalls-levels
[usage.calls-matrix]: ../specs/tool-calls.md#requirement-contribution-matrix-usagecalls-matrix
[usage.calls-matrix-select]: ../specs/tool-calls.md#requirement-matrix-selection-usagecalls-matrix-select
[usage.calls-metric]: ../specs/tool-calls.md#requirement-metric-switch-usagecalls-metric
[usage.calls-ranked-list]: ../specs/tool-calls.md#requirement-ranked-call-list-usagecalls-ranked-list
[usage.calls-row-expand]: ../specs/tool-calls.md#requirement-call-row-details-usagecalls-row-expand
[usage.calls-scoped-views]: ../specs/tool-calls.md#requirement-scoped-call-views-usagecalls-scoped-views
[usage.calls-subagent-figures]: ../specs/tool-calls.md#requirement-subagent-figures-usagecalls-subagent-figures
[usage.calls-subagent-section]: ../specs/tool-calls.md#requirement-subagent-section-usagecalls-subagent-section
