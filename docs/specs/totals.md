# Token Usage Totals Specification

## Purpose

The usage total for a chosen period in Token usage, the period choices and how they step, and the bars. How the figures are grouped (model or session), the day selection and the breakdown tables are in `group-by.md`.

## Requirements

### Requirement: Totals hero and stats `usage.totals-hero`

The system SHALL show the total for the chosen period and unit as the hero, with the peak, active-bucket count and average of the period's bars.

#### Scenario: Period with no usage

- **GIVEN** the chosen period holds no usage
- **WHEN** Totals is shown
- **THEN** the panel shows an empty-range message naming the period instead of bars

### Requirement: Unit toggle `usage.totals-unit-toggle`

The system SHALL show a labelled toggle right of the period pill in the hero that switches every figure between tokens and cost.

#### Scenario: Switch to cost

- **GIVEN** Totals shows tokens
- **WHEN** the user clicks the unit toggle
- **THEN** the hero, bars, stats and tables show dollars

#### Scenario: Label follows the unit

- **GIVEN** the unit is tokens
- **WHEN** the toggle is shown
- **THEN** it reads "Tokens" with its symbol
- **AND** after one click it reads "Cost" with its symbol

#### Scenario: Toggle beside the period

- **GIVEN** the hero shows the period pill
- **WHEN** the panel is at its normal width
- **THEN** the unit toggle sits to the right of the period pill on the same row

### Requirement: Period menu `usage.totals-period-menu`

The system SHALL offer a period menu with a Rolling group (Last 24 hours, Last 7 days, Last 30 days, ending now) and a Calendar group (Today, This week from Monday), each row showing its real dates. No period is longer than 30 days (see `usage.window-max-30-days`).

#### Scenario: Default period

- **GIVEN** the panel opens
- **WHEN** Totals first shows
- **THEN** the period is Last 7 days

#### Scenario: Dates in local time

- **GIVEN** the viewer's time zone
- **WHEN** a period's dates are shown
- **THEN** they use the viewer's local time zone

### Requirement: Period stepping `usage.totals-step`

The system SHALL step every period back and forward with the arrows beside the period pill. A calendar period steps by its own calendar unit (a day or a week from Monday). A rolling period (Last 24 hours, Last 7 days, Last 30 days) steps by its own length, so Last 7 days steps back to the 7 days before it, and its dates replace "ending now" in the pill. Stepping back never requests more than 30 days (see `usage.window-max-30-days`).

#### Scenario: Step a rolling period back

- **GIVEN** the period is Last 7 days, 10 – 16 Dec
- **WHEN** the user presses the previous arrow
- **THEN** the period becomes 3 – 9 Dec and only those 7 days are requested

#### Scenario: Step a calendar period back

- **GIVEN** the period is This week
- **WHEN** the user presses the previous arrow
- **THEN** the period becomes the week before and only that week is requested

### Requirement: Forward arrow `usage.totals-step-forward`

The system SHALL disable the forward arrow while the period is the current one, and SHALL never step beyond now.

#### Scenario: Current period

- **GIVEN** the period is Last 7 days ending now, or This week
- **WHEN** the panel shows the arrows
- **THEN** the forward arrow is disabled and the back arrow is enabled

#### Scenario: Step forward

- **GIVEN** the period has been stepped back twice
- **WHEN** the user presses the forward arrow
- **THEN** the period moves one step towards now

### Requirement: Back to now `usage.totals-back-to-now`

While the period is stepped back from now, the system SHALL show a "Back to now" button next to the unit toggle that returns to the same period ending now, and SHALL hide it otherwise.

#### Scenario: Return

- **GIVEN** the period is 3 – 9 Dec, stepped back from Last 7 days
- **WHEN** the user presses "Back to now"
- **THEN** the period is Last 7 days ending now and the button is hidden

### Requirement: Bar granularity `usage.totals-granularity`

The system SHALL draw hourly bars for a one-day period and daily bars for a week or a 30-day period.

#### Scenario: One-day period

- **GIVEN** the period is Today or Last 24 hours
- **WHEN** bars are drawn
- **THEN** each bar is one hour

#### Scenario: Weekly period

- **GIVEN** the period is This week
- **WHEN** bars are drawn
- **THEN** each bar is one day, labelled with its weekday

### Requirement: Bar readout `usage.totals-readout`

The system SHALL show a readout above the bars with the period's total, its average bar and its peak bar. Hovering a bar shows that bar's card instead (see `usage.model-day-hover`).

#### Scenario: Changing the period

- **GIVEN** a bar is selected
- **WHEN** the period changes
- **THEN** the selection is cleared and the readout describes the new period

### Requirement: Bars stacked by model `usage.totals-model-stack`

The system SHALL stack the bars by model.

#### Scenario: Two models in one bar

- **GIVEN** a period in which two models were used
- **WHEN** bars are drawn
- **THEN** each bar is stacked by model

### Requirement: Model focus `usage.totals-model-focus`

When the user clicks a row in the By model table, the system SHALL focus that model and dim the others; agents focus the same way (see `usage.group-focus`).

#### Scenario: Focus a model

- **GIVEN** the models table is shown
- **WHEN** the user clicks a model row
- **THEN** that model stays bright and every other model is dimmed

#### Scenario: Clear focus

- **GIVEN** a model is focused
- **WHEN** the user clicks it again
- **THEN** all models are shown normally
