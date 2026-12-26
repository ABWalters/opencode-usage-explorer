# Standalone CLI and local dashboard

## At a glance

### What

Add a path-installed `usage-explorer` CLI for a grouped usage report and a
standalone read-only local dashboard, while keeping the Rune panel and preview
working.

### Why now

The existing usage queries and definitions can serve people who want a report
or a local dashboard without opening OpenCode Desktop.

### Key choice

Share one owned `createUsage`/database lifecycle between thin CLI and HTTP
adapters. Keep the CLI report complete and bounded to 30 days; make the
dashboard a same-origin loopback app with no access to arbitrary paths or raw
database contents.

Impact: `high: public CLI, JSON and HTTP contracts`

## Scope

In: the `usage` and `serve` commands, argument and report contracts, a local
read-only dashboard and its bounded API, documentation, focused tests and
verification of both standalone entry points and the existing Rune/preview
entry points.

Out: package publishing, LAN access or authentication, multi-machine views,
plan limits, bridge or fleet behavior, changing live OpenCode configuration,
and API access to raw database rows, credentials or filesystem paths.

## How it works

- **Shared core:** A single `createUsage`/database lifecycle owns database
  resolution, read-only access, validation, period handling, existing counting
  rules and exact grouped totals. CLI and HTTP adapters call that core; neither
  reimplements usage SQL or owns a second database lifecycle.
- **CLI:** `usage-explorer usage --by model|agent` defaults to `model`.
  Exactly one period form is accepted: `--last 7d` (default), `--this-week`,
  or `--from YYYY-MM-DD --to YYYY-MM-DD`. Explicit date endpoints are inclusive
  in the selected local time zone. `--tz` selects an IANA zone; absent it, use
  the process's local zone. `--database` selects the local database and
  `--json` selects the stable versioned JSON report. Reject an effective range
  over 30 days rather than clipping it.
- **Report:** JSON version 1 includes the selected grouping and resolved
  inclusive local dates/time zone, exact whole-scope token and recorded USD
  totals, and complete per-model or per-agent rows with their token and
  recorded USD totals. Keep deterministic row ordering. The text report shows
  the same scope and totals. If estimates are explicitly enabled with
  `--api-pricing`, report the same-scope estimate and coverage separately from
  recorded USD; use an unavailable status when no usable estimate exists.
  Never add estimates to recorded cost or calculate report totals from
  display-bounded chart slices.
- **Dashboard:** `usage-explorer serve` serves built assets and its read-only
  API from one same-origin HTTP server bound only to `127.0.0.1`. It takes
  optional `--port`, `--database`, and opt-in `--api-pricing` (off by default).
  Runtime assets resolve from the installed checkout, not the current working
  directory; serving never starts Vite. Validate an allowlisted, bounded API
  request and explicitly validate Host and same-origin Origin without enabling
  CORS. Do not expose a caller-controlled database path or raw rows.
- **Compatibility:** Preserve the existing Rune entry and preview commands.
  The standalone dashboard is single-machine and does not show plan limits.

## UX / Interfaces

The dashboard follows the approved handoff at
a local scratch folder outside this repository (for example `scratch/usage-explorer-standalone-design/HANDOFF.md`) and
its Model and Session references. It must identify the active time scope and grouping,
keep recorded cost distinct from optional estimates, and show empty, loading
and failure states. A usage report must make its resolved dates and time zone
visible so a saved report is interpretable.

## Sticky surfaces

Existing usage definitions and aggregation in `src/` remain the source of
truth. The new path-installed CLI, JSON report and local HTTP API are consumed
outside the Rune panel and require stable contracts. The HTTP surface is
loopback-only, bounded and read-only; Host and Origin checks are part of the
server boundary.

```diff
+usage-explorer usage --by model|agent [period] [--database path] [--tz zone] [--json]
+usage-explorer serve [--port port] [--database path] [--api-pricing]
+JSON v1: { schemaVersion, groupBy, period, totals, groups }
 Rune panel and preview entry points remain available.
```

## Decisions

- **Access and contracts:** Chosen: keep the dashboard local-only with a
  bounded same-origin API and version the exact grouped CLI report. Why: the
  requested standalone feature needs usable local interfaces without exposing
  the database. Rejected: publishing a package or exposing LAN access.
  Consequence: only local users can reach the dashboard; API and JSON changes
  need contract care. Door: the CLI and dashboard can be reverted without
  changing persisted data. See
  [the architecture decision](../decisions/2026-12-21-standalone-usage-core.md).
- CLI date ranges use inclusive local calendar dates; rolling periods are
  measured back from now. The 30-day cap is a rejection boundary, not a
  truncation rule.
- API pricing is opt-in in both standalone entry points. Its scope and coverage
  match the requested report/view, and it never changes recorded USD.
- One shared usage/database lifecycle serves both adapters. See
  [the architecture decision](../decisions/2026-12-21-standalone-usage-core.md).
- No package publication or new LAN/auth/configuration surface is part of this
  change.

## Tasks

- [x] Add and lint the standalone behavior spec and persona flow.
- [x] Extract or expose the shared `createUsage`/database lifecycle without
      changing the existing Rune contract.
- [x] Implement CLI argument validation, exact grouped report, stable JSON
      schema, error exits and opt-in same-scope estimate.
- [x] Implement the same-origin loopback server, bounded allowlisted API and
      cwd-independent production assets; preserve Rune and preview entry points.
- [x] Implement the approved dashboard design with empty, loading and error
      states.
- [x] Add focused tests for period boundaries, report totals/schema, errors,
      database lifecycle, API bounds and Host/Origin checks.
- [x] Keep standalone chart slices bounded while returning complete model and
      agent reports from the same raw totals read; keep Rune's wire unchanged.
- [x] Reject invalid standalone session-day and tool-call paging inputs before
      reader dispatch; use the earliest instant for repeated local midnight.

## Verification

Done when:

- Scoped spec and flow lint has zero errors and one advisory warning: the
  standalone spec is 310 lines, above the linter's 300-line split suggestion.
- Focused CLI tests cover defaults, mutually exclusive periods, local date
  inclusivity, time zones, the 30-day rejection, deterministic schema and
  error exits. Pricing tests prove it is off by default, separate from recorded
  USD, and reports matching-scope coverage or unavailability.
- Focused server tests prove loopback binding, same-origin Host/Origin
  enforcement, no CORS, bounded allowlisted requests, read-only operation and
  cwd-independent built assets.
- The dashboard is checked against its approved design at its target viewport
  and a narrow viewport; existing Rune and preview entry points still work.
- `pnpm typecheck`, the three focused Bun test files, and
  `pnpm build` pass. Scoped spec/flow/test coverage lint passes.
- Scoped `oxlint` passes for the changed server, CLI, browser adapter, UI
  state/readout and focused tests.
- The 10,000-row cap fixture proves the dashboard exact report matches the CLI
  aggregator while the chart drops its oldest whole bucket. Validation tests
  cover reversed/over-limit session days and fractional/oversized paging.
  The Havana 2025-11-02 test confirms both explicit bounds use the first
  repeated midnight.
- Synthetic-database CLI and server smoke checks passed. Model and Session
  screenshots at 1280×960, with an open session tile and selected detail tab,
  are in a local scratch folder outside this repository (for example `scratch/usage-explorer-standalone-evidence/`).
  The CLI was run from that directory and the server used built assets resolved
  from the checkout.
- The smoke data is synthetic. A live OpenCode database and interactive Rune
  runtime were not exercised; `pnpm build` confirms Rune packaging only.

## Outcome

Implemented the CLI and local dashboard, then addressed review findings for
exact dashboard totals, standalone input bounds, repeated-midnight dates and
sub-cent output. Changes are committed locally; no push or merge was done.
