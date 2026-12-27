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
`--api-pricing`, which reads one period live; that is an argument error, exit 2.

#### Scenario: Unknown option

- **GIVEN** the user runs `usage-explorer sessions --vs previous`
- **WHEN** the arguments are read
- **THEN** the command exits 2 with `Unknown option "--vs"` and reads nothing

### Requirement: Period B `compare.periods`

`--vs previous` SHALL name the same number of local days that end just before period A starts.
For a rolling period (`--last`), B SHALL be the same duration ending where A starts. For a dated
period (`--this-week` or `--from`/`--to`), B SHALL be the same count of local calendar dates
ending the day before A's first date. `--vs <from>..<to>` SHALL name B by two inclusive local dates,
with the same rules as `--from`/`--to`. Both forms SHALL keep to the same day limit as the period
command they accompany. `--vs previous` with `--all` SHALL be an argument error, because `--all`
has no start. A malformed `--vs` value SHALL be an argument error, exit 2.

#### Scenario: Previous week

- **GIVEN** period A is `--from 2026-12-13 --to 2026-12-19`
- **WHEN** the user runs `--vs previous`
- **THEN** period B is `2026-12-06` to `2026-12-12`

#### Scenario: All history has no previous

- **GIVEN** the user runs `--all --vs previous`
- **WHEN** the arguments are read
- **THEN** the command exits 2, names `--vs <from>..<to>` as the alternative, and reads nothing

### Requirement: Rows and changes `compare.rows`

Each table SHALL list every row that is in A or B, matched by key. For each metric, the output
SHALL give A's value, B's value, the change (A minus B) and the percent change (the change over
the absolute value of B). The percent is null when B is zero or a value is missing. A row that is
in one period only SHALL say so: `presence` is `a-only` or `b-only`. The missing side takes 0 for
counts and money, and null for a median. Rows SHALL sort by the table's first metric, largest
first, then by key.

#### Scenario: A row in one period only

- **GIVEN** a model that has requests in A and none in B
- **WHEN** the table is built
- **THEN** the row has `presence` `a-only`, B's value 0 and a null percent

### Requirement: Unequal lengths `compare.lengths`

Each period SHALL report its length in days. A dated period counts its local calendar dates. A
rolling period counts its requested days. When the two lengths differ, the output SHALL say so, and
the totals SHALL NOT be read as like for like.

#### Scenario: Unequal lengths

- **GIVEN** period A has 7 days and period B has 1 day
- **WHEN** the output is written
- **THEN** `equalLength` is false, and the text view says the periods differ in length

### Requirement: JSON compare block `compare.json`

With `--vs`, the JSON report SHALL add one `compare` object. The object SHALL have
`schemaVersion` 1, `vs` (`previous` or `range`), `a` and `b` (each with `from`, `to`, `timeZone` and
`days`), `equalLength` and `sections`. Each section has `id`, `metrics` and `rows`; each row has
`key`, `name`, `presence` and `metrics`, and each metric has `a`, `b`, `change` and `percent`. The
compare object lists every row, unlike the text view, which honours `--limit`. Without `--vs`, the
report has no `compare` key and its other fields are unchanged. With `--vs`, the other fields still
describe period A alone.

#### Scenario: Single-period output is unchanged

- **GIVEN** a report requested without `--vs`
- **WHEN** it is written
- **THEN** it has no `compare` key and the same fields as before

### Requirement: Text view `compare.text`

The text view SHALL show a heading, both periods with their days and time zone, one line that says
how B was chosen, and the rule for change and percent. A table SHALL show A, B, change and % for
each label. A section with one row (totals) SHALL print one line per label. A table with more rows
than `--limit` SHALL say how many rows it leaves out. Rows in one period only SHALL be marked `A
only` or `B only`, and a percent with no base SHALL read `new` or `gone`.

#### Scenario: Totals and groups

- **GIVEN** `usage --by model --vs previous`
- **WHEN** the text view is written
- **THEN** totals print first, one line per metric, then the model table with A and B side by side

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
