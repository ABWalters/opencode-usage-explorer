# Share strips and session map refinement

## At a glance

### What

Replace model and agent share rings with a common 2 px-gap strip, reuse it in
session Breakdown and Cost drivers, and make the session map pack readable tiles
for the selected period.

### Why now

The approved Storyboard settles the share and session-selection layout. This
brings the production panel into line without changing the pricing model or
Tool calls.

### Key choices

- One reusable share strip uses the row's color and cross-filters with its
  corresponding table; cost drivers are read-only and use cost shares.
- Session tiles use ranked, measured packing and omit low-ranked sessions until
  all slots fit a title. The map stays interactive and returns focus after detail.
- Keep the period selector and metric control; remove period-level day
  selection, while retaining Timeline's own day controls.

Impact: `low`

## Scope

In: Model share presentation, Session map selection and packing, session
Breakdown and Cost drivers presentation, focused behavior tests, fixture preview
captures and this plan/spec/flow.

Out: pricing calculations, Tool calls, Timeline controls, picker behavior,
server/data changes and Storyboard source.

## Verification

Use targeted map/share behavior tests, then inspect the fixture preview at 760
and 390 px, including Model, Breakdown, Cost drivers and session selection.

## Tasks

- [x] Implement strips, map sizing/packing and selection return behavior.
- [x] Update behavior requirements and persona flow.
- [x] Add targeted behavior checks and capture the primary preview states.

## Outcome

Implemented on `feat/refine-usage-layout`. `pnpm typecheck` and
`bun test test/session-map.test.ts` pass. The synthetic preview was captured at
760 px and 390 px for Model and Session at
`/tmp/opencode/usage-layout-final-evidence/`. The Session tile and Breakdown are
visible; Cost drivers was not separately opened in the captured browser states.
The installed Playwright CLI could not find its bundled browser, so captures use
the system Chromium executable. No Storyboard source or old preview was changed.
