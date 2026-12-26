# Persona flow: inspect usage by model

## Persona

A developer reviewing their recent OpenCode usage wants to see when tokens or
cost accumulated and which models and agents contributed.

## Flow

1. The developer opens Token usage; the panel starts in Model on the rolling
   seven-day period.
2. They inspect the chart and its readout, then select a day to see that day's
   total and breakdown.
3. They focus an agent or model row. Model focus dims the other models' chart
   segments; agent focus narrows the chart totals to that agent. Each focus
   filters the other table.
4. They can clear the day while keeping row focus, or clear row focus while
   keeping the day selection.
5. In cost mode, they can inspect a marked By model cell's recorded and
   verified API-equivalent split. Model ranking, shares, hero and footer use
   the same combined known-value basis; the chart and By agent remain recorded-only.
   Cost info explains pending, partial and failed pricing without a separate hero
   estimate line. This applies in desktop and standalone. Standalone keeps its
   exact report and CLI recorded amounts separate; an omitted day is refetched
   inside the clipped parent period before its exact cost is shown.
6. When they select a session day for its Timeline, that detail is requested
   separately from the summary and slices, which share one database snapshot.

## Requirements

- [`usage.subscription-api-estimate`](../specs/totals.md)
- [`usage.group-control`](../specs/group-by.md)
- [`usage.model-cross-filter`](../specs/group-by.md)
- [`usage.model-day-select`](../specs/group-by.md)
- [`usage.model-donut`](../specs/group-by.md)
- [`usage.session-slices`](../specs/data.md)
- [`usage.session-load-day`](../specs/session-detail.md)
