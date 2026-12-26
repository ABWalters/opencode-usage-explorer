# Usage period and custom time selection

## Purpose

The shared time picker used by the Desktop panel and standalone dashboard.
It preserves established periods and lets a developer isolate recent usage or
choose exact local start and end times. Custom times use 15-minute query-bound
precision but the Totals chart remains hourly or daily.

## Requirements

### Requirement: Existing periods and elapsed-hour shortcuts `usage.time-picker-periods`

The shared picker SHALL offer the existing Rolling periods (Last 24 hours,
Last 7 days and Last 30 days) and Calendar periods (Today and This week) with
their current bounds, plus rolling 1-hour, 3-hour, 6-hour and 12-hour choices.
The short choices are exact elapsed durations ending at the `now` captured for
the read, not calendar-aligned periods. The Desktop panel and standalone
dashboard expose the same choices.

#### Scenario: Preserve an existing calendar period

- **GIVEN** the user chooses Today
- **WHEN** the picker resolves its bounds
- **THEN** it uses the existing local calendar-day bounds, not an elapsed
  24-hour range

#### Scenario: Choose a rolling three hours

- **GIVEN** the captured time is 14:07
- **WHEN** the user chooses 3 hours
- **THEN** the interval ends at 14:07 and starts exactly 3 elapsed hours earlier

#### Scenario: Refresh a rolling duration

- **GIVEN** the selected period is 1 hour and a refresh occurs later
- **WHEN** the new read resolves
- **THEN** its end is the fresh clock captured for that load and its start is
  one elapsed hour earlier

### Requirement: Short and custom range stepping `usage.time-picker-step`

The period arrows SHALL step a selected short duration or custom range by its
elapsed length, show the stepped interval as fixed, and restore the rolling
short choice when stepping forward reaches the current interval.

#### Scenario: Step a rolling duration back

- **GIVEN** the selected period is a rolling 3 hours
- **WHEN** the user steps back
- **THEN** the preceding 3-hour interval is selected as fixed

#### Scenario: Step forward to the current interval

- **GIVEN** the selected 3-hour interval is exactly one duration before now
- **WHEN** the user steps forward
- **THEN** the rolling 3-hour choice is restored

#### Scenario: Do not step into the future

- **GIVEN** the next fixed interval would end after the fresh current time
- **WHEN** the period arrows are shown
- **THEN** the forward arrow is disabled

### Requirement: Custom local endpoints `usage.time-picker-custom-range`

The shared picker SHALL let the user choose explicit local start and end dates
and 24-hour times using non-text 15-minute controls, with both dates shown
explicitly and the viewer's IANA time zone identified. The range is start
inclusive and end exclusive, so a range crossing midnight has an end date on
the following local day.

#### Scenario: Custom range across midnight

- **GIVEN** the viewer selects 22:30 on one date and 01:30 on the next date
- **WHEN** they apply the range
- **THEN** the start is included, the next-day end is excluded, and the request
  covers exactly that interval

#### Scenario: Fixed custom range refresh

- **GIVEN** the applied custom interval has valid fixed endpoints
- **WHEN** a refresh occurs
- **THEN** the same two instants are requested again

### Requirement: Inclusive wire bounds `usage.time-picker-wire-bounds`

When a custom range is valid, the shared picker SHALL validate its half-open
elapsed duration against the maximum before adapting it to the existing
inclusive-millisecond request as `from = start` and `to = end - 1 millisecond`,
without changing the wire schema or CLI behavior.

#### Scenario: Adjacent custom ranges

- **GIVEN** the first range ends at instant T and the next range starts at T
- **WHEN** both ranges are read
- **THEN** instant T is counted only in the second range

#### Scenario: Exact maximum before wire conversion

- **GIVEN** a half-open custom interval is exactly 30 elapsed days
- **WHEN** the picker validates and converts it
- **THEN** it accepts the interval and sends `to = end - 1 millisecond`

### Requirement: Existing chart granularity `usage.time-picker-chart-granularity`

The shared picker SHALL keep the existing hourly or daily chart bars when
query bounds have 15-minute precision, preserving partial first and last
buckets for usage inside the selected interval.

#### Scenario: Quarter-hour query precision

- **GIVEN** a valid custom range begins at 10:15 and ends at 11:45
- **WHEN** Totals is requested
- **THEN** the query bounds preserve those instants while the chart uses
  existing hourly bars with partial edge buckets

### Requirement: Wall-time choices `usage.time-picker-wall-time`

The shared picker SHALL derive local time choices from actual instants in the
displayed viewer zone, omitting nonexistent times during a forward clock
change and offering both occurrences of a repeated time with distinct UTC
offsets during a backward clock change, without silently normalizing or
collapsing instants.

#### Scenario: Missing local time

- **GIVEN** a local time is skipped by a forward clock change
- **WHEN** the user opens the time choices for that date
- **THEN** that time is not offered and no shifted time is selected in its place

#### Scenario: Repeated local time

- **GIVEN** a local time occurs twice during a backward clock change
- **WHEN** the user opens the time choices for that date
- **THEN** both instants are offered with distinct UTC offsets and remain
  separately selectable

### Requirement: Visible range errors `usage.time-picker-validation`

The picker SHALL show a clear, endpoint-specific error for missing endpoints,
an end not later than the start, an end in the future, or a half-open interval
longer than 30 elapsed days.

#### Scenario: Range exceeds the limit

- **GIVEN** a half-open custom range is longer than 30 elapsed days
- **WHEN** the user edits or applies it
- **THEN** the picker shows the maximum and keeps both chosen endpoints

#### Scenario: End is not after start

- **GIVEN** the custom end is equal to or earlier than the start
- **WHEN** the picker validates the draft
- **THEN** it explains that the end must be later

### Requirement: Invalid drafts do not load `usage.time-picker-invalid-draft`

While a custom draft is invalid, the picker SHALL disable Apply and make no
data request without shortening, clipping or otherwise changing an endpoint
to fit the limit.

#### Scenario: Apply invalid draft

- **GIVEN** the custom draft has an invalid endpoint
- **WHEN** the user attempts to apply it
- **THEN** no request is made and both chosen endpoints remain unchanged

### Requirement: Apply custom range `usage.time-picker-apply`

When the user chooses Apply for a valid custom draft, the picker SHALL make it
the applied fixed range and read its totals.

#### Scenario: Apply a valid custom interval

- **GIVEN** the custom endpoints are valid and no longer than 30 elapsed days
- **WHEN** the user chooses Apply
- **THEN** the interval becomes the applied fixed range and its totals are read

### Requirement: Cancel custom draft `usage.time-picker-cancel`

When a custom draft is open, the picker SHALL discard its edits and preserve
the applied period when the user chooses Cancel or presses Escape.

#### Scenario: Cancel a custom edit

- **GIVEN** the user has edited custom endpoints but has not applied them
- **WHEN** they choose Cancel or press Escape
- **THEN** the editor closes and the previous applied period remains selected

### Requirement: Applied range summary `usage.time-picker-summary`

The closed selector SHALL identify the selected interval and zone clearly
enough to distinguish a rolling duration from a fixed custom range.

#### Scenario: Distinguish rolling from fixed

- **GIVEN** the applied period is a rolling hour choice or a custom range
- **WHEN** the selector is closed
- **THEN** the summary distinguishes the rolling duration from the fixed
  endpoints and identifies the zone

### Requirement: Shared picker consumers `usage.time-picker-shared-consumers`

The Desktop panel and standalone dashboard SHALL use the same picker behavior,
including period choices, validation, zone resolution, wire-bound conversion
and refresh semantics.

#### Scenario: Same custom interval in both GUIs

- **GIVEN** the same local zone and custom endpoints are selected in Desktop
  and standalone
- **WHEN** both request Totals
- **THEN** both resolve the same instants and issue equivalent inclusive wire
  bounds

### Requirement: Existing CLI and wire contract `usage.time-picker-no-contract-change`

The picker SHALL leave standalone CLI period options, inclusive local-date
semantics and the Rune Totals wire contract unchanged.

#### Scenario: CLI contract remains stable

- **GIVEN** the user runs an existing standalone CLI period command
- **WHEN** this picker feature is installed
- **THEN** the command keeps its existing syntax and inclusive local-date
  behavior

## Related requirements

- [`usage.window-max-30-days`](data.md)
- [`usage.window-gui-periods`](data.md)
- [`usage.totals-period-menu`](totals.md)
- [`usage.totals-step`](totals.md)
- [`usage.cli-period`](standalone.md)
