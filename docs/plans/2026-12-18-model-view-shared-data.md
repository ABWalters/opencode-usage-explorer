# Model view and shared usage data

## At a glance

### What

The Model view presents period and day usage with linked model and agent
breakdowns. Shared session data supplies per-day and per-slice values for the
Model view and session detail.

### Why now

This is the first of two reviewable deliveries for the Model and Session views.

### Key choice

Keep Model as the initial view and use shared bounded usage data for its
cross-filtered tables and session-day detail, rather than adding separate reads
for each screen.

Impact: `low`

## Scope

In: the Model view, day selection, cross-filtered model and agent summaries,
session per-day data and the shared read paths they need.

Out: the Session map, session Breakdown tab, synthetic demo and final README
images. The later delivery adds those features on top of this shared-data work.

## How it works

- **Model view:** existing Totals slices feed the period chart, day selection,
  model donut and By model / By agent tables; row focus cross-filters the view.
- **Session data:** the session summary and bounded slices come from one
  Worker read under one database snapshot (`usage.session-slices`). The
  selected day's Timeline detail is a separate read requested when the user
  picks a day (`usage.session-load-day`).
- **Reference:** [Group-by decision](../decisions/2026-12-17-usage-panel-group-by-lens.md).

## Decisions

- **View state:** day selection stays selected when switching between Model and
  Session; period or unit changes clear cross-filter focus.
- **Cross-filtering:** clearing day selection leaves row focus active and
  clearing row focus leaves the day active. Model focus dims other model
  segments in the chart; agent focus narrows chart totals to that agent.
- **View selection:** the Model view and its day selection are specified in
  [`group-by.md`](../specs/group-by.md); session day data is specified in
  [`session-detail.md`](../specs/session-detail.md).

## Ontology

- **Usage slice:** a bounded value keyed by day, model and agent; used to
  aggregate model and agent tables without sending message-level rows.
- **Session day:** a session's usage for one local calendar day, retained
  separately from bounded slices so day totals remain available if old slices
  are omitted.

## UX / Interfaces

The [Model-view spec](../specs/group-by.md) defines the current Model view.
The [Model-view persona flow](../flows/model-view.md) links the user journey
to its requirements.

## Tasks

- [x] Add per-day usage and bounded model/agent slices to shared session data.
- [x] Build the Model view chart, day selection, donut and linked tables.
- [x] Keep session day reads consistent and render the selected day's detail.

## Verification

Done when:

- The Model view and its model/agent focus behavior match
  `usage.model-cross-filter` and `usage.model-day-select` in
  [`group-by.md`](../specs/group-by.md).
- Shared session data provides day detail and bounded slices without
  message-level rows; see `usage.session-load-day` in
  [`session-detail.md`](../specs/session-detail.md).
- The package build completes on this delivery tip.

At close:

- `pnpm build` — passed on the prepared delivery-one tree.

## Outcome

Delivery 1 contains the Model view and shared session-day data; the Session map
and Breakdown remain in the dependent delivery.
