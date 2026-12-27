# Period Comparison Specification

## Purpose

`--vs` lets an agent or a person compare two periods side by side in the CLI. Period A is the
period the normal options name. Period B is the period `--vs` names. The commands `usage`,
`drivers` and `context` share one mechanism, and each command only says which tables it has. The
other CLI commands (`sessions`, `session` and `cache`) do not take `--vs`.

## Requirements

### Requirement: Commands that compare `compare.command`

`usage`, `drivers` and `context` SHALL accept `--vs previous` or `--vs <from>..<to>`. Any other
command rejects `--vs` as an unknown option, exit 2. `usage --vs` SHALL NOT be combined with
`--api-pricing`, which reads one period live, nor with `--by day`, `--by week` or `--by month`,
whose buckets do not line up across two periods; each is an argument error, exit 2.

#### Scenario: Unknown option

- **GIVEN** the user runs `usage-explorer sessions --vs previous`
- **WHEN** the arguments are read
- **THEN** the command exits 2 with `Unknown option "--vs"` and reads nothing

#### Scenario: Time groupings

- **GIVEN** the user runs `usage --by month --vs previous`
- **WHEN** the arguments are read
- **THEN** the command exits 2 and reads nothing

### Requirement: Period B `compare.periods`

`--vs previous` SHALL name the same number of local days that end just before period A starts.
For a rolling period (`--last`), B SHALL be the same duration ending where A starts. For a dated
period (`--this-week` or `--from`/`--to`), B SHALL be the same count of local calendar dates
ending the day before A's first date. `--vs <from>..<to>` SHALL name B by two inclusive local dates,
with the same rules as `--from`/`--to`. A reversed range (first date after the second) SHALL be an
argument error that names `--vs`, exit 2. `--vs previous` with `--all` SHALL be an argument error,
because `--all` has no start. A malformed `--vs` value SHALL be an argument error, exit 2.

Each period SHALL keep to the day limit of the command, and the limit SHALL count local calendar
dates, not milliseconds: a dated period that crosses a daylight-saving change is not longer than
its dates. A rolling period counts its requested days.

When the two periods share days, the output SHALL give the shared local dates as `overlap`, and
the notes SHALL say those days count in both.

#### Scenario: Previous week

- **GIVEN** period A is `--from 2026-12-13 --to 2026-12-19`
- **WHEN** the user runs `--vs previous`
- **THEN** period B is `2026-12-06` to `2026-12-12`

#### Scenario: Ninety days across a daylight-saving change

- **GIVEN** `context --from 2026-08-03 --to 2026-10-31 --tz Europe/Berlin --vs previous`
- **WHEN** the periods are resolved
- **THEN** both periods are 90 days, and B is `2026-05-05` to `2026-08-02`

#### Scenario: Reversed range

- **GIVEN** the user runs `--vs 2026-12-10..2026-12-01`
- **WHEN** the arguments are read
- **THEN** the command exits 2 and the message names `--vs`

#### Scenario: All history has no previous

- **GIVEN** the user runs `--all --vs previous`
- **WHEN** the arguments are read
- **THEN** the command exits 2, names `--vs <from>..<to>` as the alternative, and reads nothing

### Requirement: Rows and changes `compare.rows`

Each table SHALL list every row that is in A or B, matched by key. For each metric, the output
SHALL give A's value, B's value, the change (A minus B) and the percent change (the change over
the absolute value of B). The percent is null when B is zero or a value is missing. A row that is
in one period only SHALL say so: `presence` is `a-only` or `b-only`. The missing side takes 0 for
counts and money, and null for a median or a mean.

Each table SHALL name its `sortBy`. A table sorted by a metric (for example `usd` or
`carriedTokens`) SHALL order the rows in A by A's value of that metric, largest first, as the
single-period report does. A tie keeps the order the single-period report gives. Rows only in B
SHALL follow the rows in A, by B's value. A table whose `sortBy` is `report` keeps the report's own
order, which applies to the totals and the context scope rows.

#### Scenario: A row in one period only

- **GIVEN** a model that has requests in A and none in B
- **WHEN** the table is built
- **THEN** the row has `presence` `a-only`, B's value 0 and a null percent

#### Scenario: Order of A's rows

- **GIVEN** `usage --by model --vs <range>`
- **WHEN** the groups table is read
- **THEN** the rows that are in A appear in the same order as the single-period report lists them

### Requirement: Partial and unequal periods `compare.lengths`

Each period SHALL report its length in days: a dated period counts its local calendar dates, and a
rolling period counts its requested days.

A period is partial when its last local day is today or later, so that day is not over. A
`--this-week` period ends on its Sunday. A rolling or all-history period ends at now and is never
partial. A partial period SHALL be marked `partial` in its span and in the text heading. A
comparison with a partial period is not equal length, even when the day counts match. When the
two day counts differ, the output SHALL say so, and totals SHALL NOT be read as like for like.

#### Scenario: A period that includes today

- **GIVEN** period A ends on today's local date and B ends before today
- **WHEN** the output is written
- **THEN** A's span has `partial` true, `equalLength` is false, and the notes say A is partial

#### Scenario: Unequal lengths

- **GIVEN** period A has 7 days and period B has 1 day
- **WHEN** the output is written
- **THEN** `equalLength` is false, and the notes say the periods differ in length

### Requirement: JSON compare block `compare.json`

With `--vs`, the JSON report SHALL add one `compare` object. The object SHALL have
`schemaVersion` 1, `vs` (`previous` or `range`), `a` and `b`, `equalLength`, `overlap` (the shared
local dates, or null), `notes` and `sections`. Each span has `kind` (the period's kind, such as
`last`, `dates`, `this-week` or `previous`), `from` and `to` (local dates), `start` and `end` (the
exact instants, ISO 8601, with `end` the last millisecond included), `timeZone`, `days` and
`partial`. Each section has `id`, `sortBy`, `metrics` and `rows`; each row has `key`, `name`,
`presence` and `metrics`, and each metric has `a`, `b`, `change` and `percent`. `notes` holds the
period notes and then the command's own notes, in the same words the text view prints.

The compare object lists every row, unlike the text view, which honours `--limit`. Without `--vs`,
the report has no `compare` key and its other fields are unchanged. With `--vs`, the other fields
still describe period A alone.

#### Scenario: Single-period output is unchanged

- **GIVEN** a report requested without `--vs`
- **WHEN** it is written
- **THEN** it has no `compare` key and the same fields as before

### Requirement: Text view `compare.text`

The text view SHALL show a heading, both periods with their days, time zone and `partial` where
it applies, one line that says how B was chosen, the rule for change and percent, and the period
notes. A table SHALL show A, B, change and % for each label. A section with one row (totals) SHALL
print one line per label. A table with more rows than `--limit` SHALL say how many rows it leaves
out. Rows in one period only SHALL be marked `A only` or `B only`, and a percent with no base SHALL
read `new` or `gone`.

#### Scenario: Totals and groups

- **GIVEN** `usage --by model --vs previous`
- **WHEN** the text view is written
- **THEN** totals print first, one line per metric, then the model table with A and B side by side

### Requirement: Drivers without data `compare.drivers-empty`

`drivers` SHALL report a mean or a median as null, not as 0, when the period has no data for it:
the mean prompt with no requests, the starting-context median with no sessions, the estimate
coverage with no requests, and the compaction median with no compactions. The text view SHALL
show an en dash for each of them.

#### Scenario: A period with no requests

- **GIVEN** a period with no requests
- **WHEN** `drivers` reports it
- **THEN** the mean prompt and the starting-context median are null

### Requirement: Drivers unpriced requests `compare.drivers-unpriced`

`drivers --vs` SHALL report the count of requests with no list price in each period, as the
`unpriced` metric of the totals. Its notes SHALL say, for A and for B, how many requests have no
price and so add nothing to USD.

#### Scenario: No price file

- **GIVEN** `drivers --vs <range>` without `--prices`
- **WHEN** the output is written
- **THEN** the totals show each period's requests without a price, and the notes say so for A and B

### Requirement: Store and database reads `compare.reads`

`usage` SHALL read both periods from the usage store inside one read snapshot, after the same
refresh (unless `--no-sync`). `drivers` and `context` SHALL read both periods inside one database
read transaction. Neither command SHALL write anything more than it already does.

#### Scenario: One snapshot

- **GIVEN** the store is refreshed while `usage --vs` runs
- **WHEN** both periods are read
- **THEN** both come from one snapshot, so the figures cannot mix two states of the store

### Requirement: Drivers split `compare.split`

`drivers --split` SHALL keep its behaviour: it compares the requests before and from one time
within period A. `--vs` compares period A with period B. The two SHALL be combined in one report
without change: the JSON keeps the `split` field, and the text view prints the split table after
the comparison. The `compare` object covers period A and period B only.

#### Scenario: Both options

- **GIVEN** `drivers --vs previous --split 2026-12-15T12:00`
- **WHEN** the report is written
- **THEN** the `split` field is as it would be without `--vs`, and `compare` holds the two periods

## Related requirements

- `usage.cli-command`, `usage.cli-period` and `usage.cli-report-json` in [`standalone.md`](standalone.md)
- `drivers.cli-split` in [`drivers.md`](drivers.md)
- `context.cli-command` and `context.output` in [`context.md`](context.md)
