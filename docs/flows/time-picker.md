# Persona flow: choose a usage time range

## Persona

A developer wants to inspect a recent usage burst or compare a known local
interval without losing the familiar period choices.

## Flow: choose a rolling duration

Goal: inspect usage over the last few elapsed hours.

### Main success scenario

1. The developer opens the shared period picker from Desktop or the standalone
   dashboard and sees the existing and new choices with the same behavior.
   [usage.time-picker-periods] [usage.time-picker-shared-consumers]
2. They choose 1, 3, 6 or 12 hours. The interval ends at the fresh clock
   captured for that read and spans exactly the chosen elapsed duration.
   [usage.time-picker-periods]
3. The query uses the exact interval while the chart retains the existing
   hourly granularity. [usage.time-picker-chart-granularity]
4. On refresh, the interval advances to the fresh clock while retaining the
   same elapsed length. [usage.time-picker-periods]

### Extensions

3a. When they step back from a rolling duration, the prior interval becomes
fixed; stepping forward to the current interval restores the rolling choice.
[usage.time-picker-step]

## Flow: choose a custom interval

Goal: inspect usage between two local date-times.

### Main success scenario

1. The developer opens the shared picker and selects Custom range.
   [usage.time-picker-custom-range]
2. They choose a start date and time, then an end date and time.
   [usage.time-picker-custom-range]
3. They review the viewer-zone interval and resolve any visible validation
   errors. [usage.time-picker-summary] [usage.time-picker-validation]
4. They choose Apply for the valid interval.
   [usage.time-picker-apply] [usage.time-picker-wire-bounds]
5. On refresh, the same fixed interval is requested again.
   [usage.time-picker-custom-range]

### Extensions

2a. When the end date is the next day, the picker shows both dates and treats
the interval as crossing midnight, not as a reversed same-day time.
[usage.time-picker-custom-range]

3a. When a local time is skipped or repeated by a clock change, they choose
from the available instant-keyed options. [usage.time-picker-wall-time]

3b. When the interval exceeds 30 elapsed days, the picker keeps both endpoints
unchanged, explains the limit and issues no request. [usage.time-picker-validation]

4a. When they choose Cancel or press Escape, the draft is discarded and the
previous applied range remains selected. [usage.time-picker-cancel]

4b. When they step an applied custom range, the arrows move by that range's
elapsed length and do not enter the future. [usage.time-picker-step]

## Requirements

- [`usage.time-picker-periods`](../specs/time-picker.md)
- [`usage.time-picker-step`](../specs/time-picker.md)
- [`usage.time-picker-custom-range`](../specs/time-picker.md)
- [`usage.time-picker-wire-bounds`](../specs/time-picker.md)
- [`usage.time-picker-chart-granularity`](../specs/time-picker.md)
- [`usage.time-picker-wall-time`](../specs/time-picker.md)
- [`usage.time-picker-validation`](../specs/time-picker.md)
- [`usage.time-picker-invalid-draft`](../specs/time-picker.md)
- [`usage.time-picker-apply`](../specs/time-picker.md)
- [`usage.time-picker-cancel`](../specs/time-picker.md)
- [`usage.time-picker-summary`](../specs/time-picker.md)
- [`usage.time-picker-shared-consumers`](../specs/time-picker.md)

[usage.time-picker-apply]: ../specs/time-picker.md#requirement-apply-custom-range-usagetime-picker-apply
[usage.time-picker-cancel]: ../specs/time-picker.md#requirement-cancel-custom-draft-usagetime-picker-cancel
[usage.time-picker-chart-granularity]: ../specs/time-picker.md#requirement-existing-chart-granularity-usagetime-picker-chart-granularity
[usage.time-picker-custom-range]: ../specs/time-picker.md#requirement-custom-local-endpoints-usagetime-picker-custom-range
[usage.time-picker-periods]: ../specs/time-picker.md#requirement-existing-periods-and-elapsed-hour-shortcuts-usagetime-picker-periods
[usage.time-picker-shared-consumers]: ../specs/time-picker.md#requirement-shared-picker-consumers-usagetime-picker-shared-consumers
[usage.time-picker-step]: ../specs/time-picker.md#requirement-short-and-custom-range-stepping-usagetime-picker-step
[usage.time-picker-summary]: ../specs/time-picker.md#requirement-applied-range-summary-usagetime-picker-summary
[usage.time-picker-validation]: ../specs/time-picker.md#requirement-visible-range-errors-usagetime-picker-validation
[usage.time-picker-wall-time]: ../specs/time-picker.md#requirement-wall-time-choices-usagetime-picker-wall-time
[usage.time-picker-wire-bounds]: ../specs/time-picker.md#requirement-inclusive-wire-bounds-usagetime-picker-wire-bounds
