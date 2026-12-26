# Shared Usage Explorer time picker

## At a glance

### What

Extend the period selector used by the Desktop panel and standalone dashboard.
Keep current period choices and add exact rolling-hour shortcuts plus an
explicit custom start/end range.

### Why now

The current selector offers only rolling day/week/month and calendar day/week
periods. It cannot directly isolate a short usage burst or a known local-time
interval.

### Key choice

Keep the current period model and inclusive millisecond wire contract intact.
Represent new hour shortcuts as elapsed durations ending at each read's `now`.
Represent custom user input as a half-open local interval and adapt it to the
existing inclusive request only after validating the exact instants. Reject
invalid or over-limit ranges; never clip them.

Impact: `low`

## Scope

In: shared period selection and custom range behavior, existing range limits,
local-time validation, range labels and tests for both Desktop and standalone
GUI consumers.

Out: CLI period syntax or report changes, wire/protocol changes, new data
aggregation, dependency changes, pricing, persisted selection, and changes to
other time-range controls.

## How it works

- **Existing periods:** `src/model/period.ts` represents relative or calendar
  day/week/month periods.
  The GUI exposes rolling 24 hours, 7 days and 30 days, plus Today and This
  week. A calendar month is deliberately absent.
- **Existing bounds:** `src/model/range.ts` creates inclusive millisecond
  `start` and `end` bounds.
  The current rolling periods are not arbitrary elapsed durations: day, week
  and month have their own alignment rules. Do not silently reinterpret them.
- **Existing limit:** `src/shared/time.ts` and the wire request enforce a
  maximum of 30 elapsed
  days. `src/wire/totals.ts` documents `[from, to]`, inclusive. The server
  rejects oversize reads; it does not shorten them.
- **Existing bars:** the wire offers only hourly or daily bars. A 15-minute
  input step controls
  query-bound precision; it does not imply 15-minute chart bars. Preserve
  partial first and last hourly buckets rather than synthesizing quarter-hour
  slices.
- **Shared read:** `src/gui/state/use-usage.ts` is the shared loader used by
  Rune and the
  standalone dashboard. It captures `now` for every load and re-reads on
  refresh. The same chosen period therefore needs to resolve consistently
  through both entry points.
- **CLI boundary:** existing standalone CLI date ranges use inclusive local
  calendar dates.
  This feature must not change CLI syntax or report semantics.
- **Storyboard:** the approved mock is a design reference, not product approval.
  Its proposed end-exclusive custom interval, 15-minute grid and local-time
  editor still need the exact runtime behavior and validation in this plan.

### New picker behavior

- **Existing choices:** keep all current rolling and calendar choices and
  their existing stepping.
- **Elapsed choices:** add rolling 1h, 3h, 6h and 12h choices. Each is exactly
  that many elapsed hours ending at the captured `now`, not an aligned
  calendar period.
- **Custom endpoints:** add custom local start and end dates, each with
  non-text 24-hour time selectors in 15-minute increments. These increments
  select exact query bounds but do not change existing hourly/daily chart
  granularity. Keep dates explicit across midnight. Show the viewer's IANA
  zone and local endpoints, including UTC offsets when needed.
- **Range boundary:** treat the custom selection as `[start, end)`. Check its
  half-open elapsed duration against the 30-day cap before adapting it to the
  existing wire as `from = start` and `to = end - 1`. Preserve inclusive
  filtering, no overlap between adjacent intervals and partial edge-hour
  buckets.
- **DST choices:** build local time choices from actual instants in the
  selected zone. Omit nonexistent wall times and distinguish repeated times
  with their UTC offsets. Do not silently normalize a gap or collapse instants.
- **Validation:** show clear errors for missing endpoints, start not before
  end, future end and ranges over 30 elapsed days. Keep Apply disabled while
  invalid. Do not clip or rewrite either endpoint. Apply commits a valid fixed
  range; Cancel or Escape discards the draft.
- **Refresh:** rolling durations recalculate their end from the fresh clock
  captured by each load in both GUI entry points. Custom ranges keep fixed
  endpoints on refresh. Existing calendar/rolling refresh behavior stays.
- **Navigation:** identify the range and viewer's local timezone in the closed
  selector summary. New duration and custom ranges step by their elapsed
  length; forward stepping is disabled past fresh `now`. Stepping a rolling
  duration back shows a fixed interval; stepping forward to the current
  interval restores the rolling choice.

## Decisions

- **Elapsed choices:** the four new hour choices are exact elapsed durations;
  they do not alter existing rolling or calendar bounds.
- **Custom time zone:** local choices come from actual instants; omit clock-gap
  choices and expose both repeated instants with their UTC offsets.
- **Range boundary:** validate the half-open elapsed duration against the cap
  before converting the exclusive end to the inclusive wire millisecond.
- **Protocol and CLI:** retain existing bar granularity, wire schema and CLI
  semantics; a protocol or CLI change needs a separate decision.

## UX / Interfaces

Use the approved Storyboard page (open-presets-and-custom-range, served from a private dev host)
as a layout and interaction reference. The source and notes are in
a local scratch folder outside this repository (for example `scratch/usage-time-selector-board`). The mock combines
quick rolling choices and a custom calendar editor with Apply/Cancel, a live
summary and a visible 30-day correction. Its fixture is UTC and does not prove
DST behavior. The [behavior spec](../specs/time-picker.md) defines the picker
contract; the [persona flow](../flows/time-picker.md) covers rolling and
custom-range journeys.

The shared GUI selector is the only UI surface in scope. Rune and standalone
must render the same choices, validation and endpoint semantics. Standalone
CLI is not part of this shared GUI surface. The change is independent of
pending PR #19 and installed v6; do not merge its branch, assume its version
claims, or widen this work into CLI or protocol changes.

## Tasks

- [x] Resolve the time-picker behavior in the shared model without changing
      existing period semantics or wire schemas.
- [x] Implement shared GUI quick choices and custom local start/end controls,
      with accessible keyboard, focus, Apply and Cancel behavior.
- [x] Generate time choices from instants in the viewer's zone; omit DST gaps
      and distinguish repeated wall times by UTC offset.
- [x] Preserve exact custom bounds in displayed summaries and every affected
      bounded totals request; check the 30-day cap before end-exclusive to
      end-inclusive conversion, reject over-limit input without clipping and
      retain partial edge-hour buckets.
- [x] Check the actual UI at the approved viewport and a narrow viewport,
      including invalid and applied states.

## Verification

Local implementation checks:

- `pnpm typecheck` passes.
- `TZ=UTC bun test test/period.test.ts test/time-picker.test.ts` passes
  (25 tests, 133 assertions), including frozen duration navigation, request
  bounds without bucket creation, custom half-open conversion, partial buckets,
  validation, and DST gap/repeated-time choices.
- `pnpm build` passes for the Rune and standalone bundles.
- Chromium checks in the synthetic Desktop preview confirmed keyboard choice
  navigation and apply/focus restoration, the narrow editor layout and
  summary, and the retained desktop split. At 420px, calendar/endpoint/date/
  time ordering and alignment passed, the popup center differed by 0.11px,
  and status/actions were visible. This preview is not the native Desktop
  runtime.
- Standalone browser checks used this worktree's `usage-explorer serve` and
  the synthetic `synthetic-opencode.db`, not live data. The custom range
  applied the exact exclusive-end-adjusted request; the Next arrow woke at its
  eligibility deadline without an extra request and fetched only when clicked.
  At 420px the editor fit without horizontal overflow. Captures are in
  a local scratch folder outside this repository (for example `scratch/usage-explorer-standalone-evidence/`).
- The earlier PR CI check failed because of billing. No future CI result is
  assumed by these local checks.

## Outcome

Implemented and verified the shared picker, including the final reviewer fixes.
The branch is ready for review; the synthetic browser evidence does not claim
native Desktop runtime coverage, live-data validation, deployment, or a passing
future CI run.
