# Standalone Usage Specification

## Purpose

The standalone command-line report and local dashboard for one OpenCode
database. They use the existing usage definitions but do not require OpenCode
Desktop. They do not provide plan limits, multiple-machine selection, or
bridge/fleet behavior.

## Requirements

### Requirement: CLI usage command `usage.cli-command`

The path-installed executable SHALL provide `usage-explorer usage --by
model|agent`, defaulting to model, the last seven rolling days, local time,
text output and OpenCode's database, and accepting `--database <path>`,
`--tz <iana-zone>`, `--json` and opt-in `--api-pricing`; it is installed from
a checkout.

#### Scenario: Defaults

- **GIVEN** the user runs `usage-explorer usage` without options
- **WHEN** the report is produced
- **THEN** it groups by model for the last seven rolling days in the process's
  local time zone and uses OpenCode's database

#### Scenario: Explicit database and JSON

- **GIVEN** the user supplies `--database /path/opencode.db --json`
- **WHEN** the report is produced
- **THEN** the selected local database is read and one versioned JSON report
  is written to standard output

### Requirement: CLI period selection `usage.cli-period`

The command SHALL accept exactly one period form (`--last <duration>`,
`--this-week`, or `--from YYYY-MM-DD --to YYYY-MM-DD`), default to `--last 7d`,
and accept positive whole-day rolling durations from `1d` to `30d` ending now.
`--this-week` starts at local Monday midnight and ends now; explicit dates
include both local dates through midnight after `to`, exclusively. `--tz`
selects a valid IANA zone for boundaries and labels; otherwise local time is
used.

#### Scenario: Default rolling interval

- **GIVEN** no period option is supplied
- **WHEN** the CLI resolves the interval
- **THEN** it uses the seven rolling days ending at the current instant

#### Scenario: This week

- **GIVEN** the current local date is Wednesday
- **WHEN** the user selects `--this-week`
- **THEN** the interval begins Monday at local midnight and ends now

#### Scenario: Inclusive explicit dates

- **GIVEN** the user selects `--from 2026-12-01 --to 2026-12-03 --tz Europe/Berlin`
- **WHEN** the interval is queried
- **THEN** it includes all usage on local dates 1, 2 and 3 December and excludes
  usage at or after local midnight on 4 December

#### Scenario: Conflicting or incomplete periods

- **GIVEN** the user combines period forms or supplies only one explicit date
- **WHEN** arguments are validated
- **THEN** the command rejects the invocation with a usage error and does not
  query the database

#### Scenario: Invalid time zone or date

- **GIVEN** a date is malformed, `from` is after `to`, or `--tz` is not a valid
  IANA time zone
- **WHEN** arguments are validated
- **THEN** the command rejects the invocation with a usage error

### Requirement: CLI range limit `usage.cli-range-limit`

The CLI SHALL reject a scope longer than 30 elapsed days without clipping it,
checking the range before reading usage rows; local dates across a clock change
can therefore exceed the limit even when there are 30 dates.

#### Scenario: At the limit

- **GIVEN** a rolling 30-day interval or an explicit range lasting at most
  30 elapsed days
- **WHEN** the report is requested
- **THEN** the full requested interval is reported

#### Scenario: Over the limit

- **GIVEN** an explicit local-date range lasts longer than 30 elapsed days
- **WHEN** the report is requested
- **THEN** the command returns a range error naming the 30-day limit and reads
  no usage rows

### Requirement: Stable JSON report `usage.cli-report-json`

With `--json`, the CLI SHALL write one UTF-8 JSON object and newline to stdout,
without mixed diagnostics, using version 1 fields `schemaVersion`, `groupBy`,
`period` (`from`, `to`, `timeZone`, `kind`), `totals` (`tokens`, `recordedUsd`)
and `groups` rows (`key`, `name`, `tokens`, `recordedUsd`) sorted by descending
tokens then ascending key. Totals and groups cover the whole scope, not chart
slices. Dates and names are strings, tokens are non-negative integers, and USD
values are numbers.

#### Scenario: JSON contract and totals

- **GIVEN** usage exists in multiple models or agents
- **WHEN** a JSON report is requested
- **THEN** it reports the selected grouping, resolved dates and time zone,
  complete groups, and exact totals that equal the sum of those groups

#### Scenario: No usage

- **GIVEN** the selected period has no usage
- **WHEN** a JSON report is requested
- **THEN** it returns the version 1 schema with zero totals and an empty groups
  array

### Requirement: CLI JSON estimate `usage.cli-pricing-json`

When `--api-pricing` is selected, the CLI SHALL include `apiPricing` in JSON
with `status` (`available` or `unavailable`), a numeric `estimateUsd` only
when available, and `coverage` counts for `priced`, `unpriced` and
`unknownRoute` usage in the same scope.

#### Scenario: Estimate shape

- **GIVEN** API pricing was enabled
- **WHEN** JSON output is produced
- **THEN** the optional estimate and its coverage are separate from
  `totals.recordedUsd`

### Requirement: CLI text report `usage.cli-report-text`

Without `--json`, the CLI SHALL print the same grouping, resolved local dates
and zone, exact recorded token and USD totals, and complete groups as a
human-readable table, identifying an empty scope without treating it as an
error.

#### Scenario: Human-readable scope

- **GIVEN** a non-empty report
- **WHEN** text output is requested
- **THEN** the output identifies the time zone, dates, grouping and exact
  recorded totals as well as the group rows

#### Scenario: Preserve sub-cent recorded USD

- **GIVEN** a recorded amount is less than one cent
- **WHEN** text output is requested
- **THEN** the amount is not rounded to zero or to whole cents

### Requirement: CLI error exits `usage.cli-errors`

The CLI SHALL exit 0 for any completed report, 2 for invalid arguments, dates,
time zone or over-limit periods, and 1 for database or unsupported-schema
failures; on failure it writes a concise stderr diagnostic and no partial
stdout report, including in JSON mode.

#### Scenario: Invalid invocation

- **GIVEN** an invalid period combination
- **WHEN** the command exits
- **THEN** it exits 2, writes a usage diagnostic to standard error and writes
  no report to standard output

#### Scenario: Database failure

- **GIVEN** the selected database is missing or has an unsupported schema
- **WHEN** the command exits
- **THEN** it exits 1 with a concise diagnostic and no partial report

#### Scenario: Unexpected worker failure

- **GIVEN** a database reader fails with an unexpected internal error
- **WHEN** the command exits
- **THEN** it writes a generic diagnostic without exposing internal details

### Requirement: Explicit separate API estimate `usage.standalone-api-estimate`

Both standalone entry points SHALL omit estimates and make no pricing request
unless `--api-pricing` is supplied; when enabled, an estimate is separate from
recorded USD, covers the same scope, and includes priced/unpriced/unknown
coverage or an unavailable status rather than a false zero.

#### Scenario: Pricing is off by default

- **GIVEN** the user does not supply `--api-pricing`
- **WHEN** either standalone view is opened or reported
- **THEN** there is no estimate and no pricing request

#### Scenario: Same-scope estimate

- **GIVEN** pricing is enabled and only part of the selected scope can be
  priced
- **WHEN** a report or view is produced
- **THEN** the estimate and priced/unpriced/unknown coverage describe that
  same scope, separately from recorded USD

#### Scenario: No usable estimate

- **GIVEN** pricing is enabled but no message in the requested scope has a
  usable rate
- **WHEN** a report or view is produced
- **THEN** the estimate is marked unavailable, not shown as a zero-dollar
  estimate

### Requirement: Standalone dashboard command `usage.serve-command`

The system SHALL provide read-only `usage-explorer serve`, accepting optional
`--port`, `--database <path>` and `--api-pricing` (off by default), binding only
to `127.0.0.1`, and reading one selected or default OpenCode database without
plan limits, fleet or bridge behavior.

#### Scenario: Default local server

- **GIVEN** the user runs `usage-explorer serve` without options
- **WHEN** the server starts
- **THEN** it serves the dashboard on `127.0.0.1` using OpenCode's database
  with estimates disabled

#### Scenario: Custom port and database

- **GIVEN** the user supplies a port and `--database`
- **WHEN** the server starts
- **THEN** it binds that port on `127.0.0.1` and reads the selected database
  read-only

### Requirement: Built dashboard assets `usage.serve-built-assets`

The dashboard SHALL serve built assets resolved from the installed checkout,
independent of cwd and without starting Vite, while the existing Rune and
preview entry points remain available.

#### Scenario: Start outside the checkout

- **GIVEN** the executable is started from a directory other than the
  checkout
- **WHEN** the dashboard is opened
- **THEN** its built assets load without a Vite process

#### Scenario: Existing entry points

- **GIVEN** the standalone commands are installed
- **WHEN** the existing Rune panel or preview is used
- **THEN** each existing entry point remains independently usable

### Requirement: Same-origin bounded local API `usage.serve-api`

The dashboard server SHALL expose only bounded, allowlisted read-only usage
operations, rejecting unknown routes, invalid or over-30-day scopes, excessive
lists and caller-selected database paths before a read; it exposes no raw
rows, credentials, arbitrary filesystem access or writes, validates Host and
any Origin as same-origin, and enables no CORS.

#### Scenario: Allowed bounded report

- **GIVEN** a valid allowlisted request for at most 30 days
- **WHEN** the browser requests dashboard data
- **THEN** the server returns aggregated usage from the configured database

#### Scenario: Host or Origin mismatch

- **GIVEN** a request has a mismatched Host or a cross-origin Origin
- **WHEN** it reaches the dashboard API
- **THEN** the server rejects it without returning usage data

#### Scenario: Unbounded or unknown request

- **GIVEN** a request uses an unknown route, requests more than 30 days, or
  includes a caller-selected database path
- **WHEN** it reaches the dashboard API
- **THEN** the server rejects it without querying usage

### Requirement: Shared usage lifecycle `usage.standalone-shared-core`

The CLI and dashboard SHALL use one owned usage/database lifecycle for
resolution, read-only access, validation, period handling, existing counting
rules and exact grouped totals, without duplicate queries or chart-slice
totals; Rune keeps the same usage definitions.

#### Scenario: Same usage rules

- **GIVEN** the CLI, dashboard and Rune panel request the same database and
  time scope
- **WHEN** their exact totals are compared
  - **THEN** recorded token and USD totals match

### Requirement: Exact standalone totals `usage.serve-exact-totals`

The standalone dashboard SHALL return complete model and agent reports from
the same uncapped usage read as its bounded chart response, without changing
the Rune wire contract. Whole-period dashboard totals and exact report rows
agree with the CLI.

#### Scenario: Chart slice cap

- **GIVEN** usage spans more chart slices than one response can display
- **WHEN** the standalone dashboard loads the whole period
- **THEN** its full-period totals and complete report still match the CLI, even
  when the chart omits whole earlier buckets

## Related requirements

- [`usage.counting-rules`](data.md)
- [`usage.window-max-30-days`](data.md)
- [`usage.cost-definition`](index.md)
- [`usage.subscription-api-estimate`](totals.md)
- [`usage.time-picker-shared-consumers`](time-picker.md)
