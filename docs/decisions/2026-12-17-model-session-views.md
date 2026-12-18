# Group by is Model or Session, and agents live in the Model view

2026-12-17 · amends [One group-by panel replaces the Totals and Sessions views](2026-12-17-usage-panel-group-by-lens.md) · specs [docs/specs/group-by.md](../specs/group-by.md), [totals.md](../specs/totals.md), [session-detail.md](../specs/session-detail.md) · design [docs/design/usage-views/](../design/usage-views/README.md)

## Decision

- Group by is Model (the default) or Session. Agent is no longer a group. This replaces the
  Agent choice and the "opens grouped by Agent" part of the lens record; the rest of that record
  stands.
- In the Model view, clicking a day bar selects that day. The hero, donut and both tables then
  show that day. A selected day stays selected when the user switches between Model and Session.
- The Model view has two tables: By model and By agent. Clicking a row focuses it, and the other
  table and the chart narrow to it.
- Group by Session has a day strip above the session map again. Hovering a day lights its sessions.
- The session detail opens on Breakdown: the donut, By model and By agent for that session. It is
  on when the session used more than one model or agent.

## Why

- Agent is another cut of the same usage. An Agent group repeated the By agent table, and its
  chart and donut were grey and hard to read.
- Agents beside models, with a focus that filters both, answer "who spent this" without a mode switch.
- A selected day answers "what happened on Wednesday" from loaded data, with no new read.

## Alternatives

- Keep Agent as a third group (Model, Session, Agent), as in design round R3b. Rejected: the agent
  colours are too alike to read in the chart.
- An overview with cross-filtering and an agent-by-model matrix. Too dense for a side pane.

## Trade-off

- Breakdown needs the session's usage per model, agent and day. That adds a slices field to the
  session read, bounded by days × models × agents.
- Each session in the list carries its per-day usage, so the day strip and map need no new read.
