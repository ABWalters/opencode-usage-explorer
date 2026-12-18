# Session map, Breakdown and demo

## At a glance

### What

The Session view adds a per-day strip, a map of sessions and selectable session
detail with Breakdown. A synthetic demo and final README images document the
combined Model and Session experience.

### Why now

This is the second delivery and depends on the Model view and shared data in
[delivery 1](2026-12-18-model-view-shared-data.md).

### Key choice

Use the existing session list and per-day data for the map and its selection;
do not add a separate map data read.

Impact: `low`

## Scope

In: the Session day strip and block map, day-filtered sessions, session
Breakdown, synthetic demo content and final docs/README images.

Out: changes to usage counting, the Model view's behavior, and unrelated
tool-call or plan-limit features.

## How it works

- **Session view:** the shared per-day session values drive the strip and map.
  A selected day scopes the map; selecting a session opens its existing detail.
- **Breakdown:** session slices provide the model and agent splits; the tab is
  enabled only when the session used multiple models or agents.
- **Demo:** synthetic fixtures exercise the Model and Session views. README
  images show the completed feature set.
- **Reference:** [Model and Session decision](../decisions/2026-12-17-model-session-views.md)
  and [delivery 1](2026-12-18-model-view-shared-data.md).

## Decisions

- **Tab visibility:** Breakdown is disabled when it would have no useful
  split; it is not hidden.
- **Map remainder:** on a selected day, usage not represented by drawn session
  blocks may appear as a non-clickable Other sessions block; the map never
  presents a negative remainder.

## Ontology

- **Session map block:** a visual representation of a top session or a
  non-interactive remainder, sized from session usage for the selected period
  or day.
- **Session breakdown:** bounded model and agent totals from the selected
  session tree; day scope comes from session slices.

## UX / Interfaces

The [usage views design reference](../design/usage-views/README.md) includes
the Session map and Breakdown. The
[Session-map persona flow](../flows/session-map-breakdown.md) links the user
journey to requirements. Normative details are in
[`group-by.md`](../specs/group-by.md) and
[`session-detail.md`](../specs/session-detail.md).

## Tasks

- [x] Add the Session day strip and selectable session map.
- [x] Add day-scoped Breakdown with model and agent focus.
- [x] Complete synthetic preview fixtures and final README images.

## Verification

Done when:

- The Session strip and map meet `usage.session-strip` and `usage.session-map`
  in [`group-by.md`](../specs/group-by.md).
- Breakdown availability and day behavior match
  `usage.session-breakdown-visible` and `usage.session-breakdown-day` in
  [`session-detail.md`](../specs/session-detail.md).
- Synthetic preview fixtures are included, and the README points to included
  final screenshots.
- The package build completes on this delivery tip.

At close:

- `pnpm build` — passed on the prepared delivery-two tree.

## Outcome

Delivery 2 is stacked on delivery 1. It contains the Session map and
Breakdown, synthetic preview and final README images.
