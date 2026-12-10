# Token Usage Totals Specification

## Purpose

The Totals and Sessions views of Token usage: the usage total for a chosen period, the period choices and their bars, the year heatmap, and the list of top sessions drawn as blocks.

## Requirements

### Requirement: Totals hero and stats `usage.totals-hero`

The system SHALL show the total for the chosen period and unit as the hero, with the peak, active-bucket count and average of the period's bars.

#### Scenario: Period with no usage

- **GIVEN** the chosen period holds no usage
- **WHEN** Totals is shown
- **THEN** the panel shows an empty-range message naming the period instead of bars

### Requirement: Unit toggle `usage.totals-unit-toggle`

The system SHALL show a labelled toggle right of the period pill in the hero that switches every Totals and Sessions figure between tokens and cost.

#### Scenario: Switch to cost

- **GIVEN** Totals shows tokens
- **WHEN** the user clicks the unit toggle
- **THEN** the hero, bars, stats, heatmap, models table and session blocks show dollars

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

The system SHALL offer a period menu with a Rolling group (Last 24 hours, Last 7 days, Last 30 days, ending now) and a Calendar group (Today, This week from Monday, This month), each row showing its real dates.

#### Scenario: Default period

- **GIVEN** the panel opens
- **WHEN** Totals first shows
- **THEN** the period is Last 7 days

#### Scenario: Dates in local time

- **GIVEN** the viewer's time zone
- **WHEN** a period's dates are shown
- **THEN** they use the viewer's local time zone

### Requirement: Calendar period stepping `usage.totals-step-calendar`

The system SHALL step calendar periods back and forward with the arrows beside the period pill.

#### Scenario: Step back

- **GIVEN** the period is This month
- **WHEN** the user presses the previous arrow
- **THEN** the period becomes Last month, showing the month's name and year

### Requirement: Disabled period arrows `usage.totals-step-disabled`

The system SHALL disable the period arrows where stepping does not apply.

#### Scenario: Rolling period

- **GIVEN** the period is Last 7 days
- **WHEN** the panel shows the arrows
- **THEN** both arrows are disabled

#### Scenario: Forward at the current period

- **GIVEN** the period is This week
- **WHEN** the panel shows the arrows
- **THEN** the next arrow is disabled

### Requirement: Bar granularity `usage.totals-granularity`

The system SHALL draw hourly bars for a one-day period and daily bars for a week or month period.

#### Scenario: One-day period

- **GIVEN** the period is Today or Last 24 hours
- **WHEN** bars are drawn
- **THEN** each bar is one hour

#### Scenario: Weekly period

- **GIVEN** the period is This week
- **WHEN** bars are drawn
- **THEN** each bar is one day, labelled with its weekday

### Requirement: Bar readout `usage.totals-readout`

The system SHALL show a readout with the title and total of the hovered bar, or of the latest bar when no bar is hovered, listing the models that make it up.

#### Scenario: Changing the period

- **GIVEN** a bar is hovered
- **WHEN** the period changes
- **THEN** the hover is cleared and the readout shows the latest bar

### Requirement: Bars stacked by model `usage.totals-model-stack`

The system SHALL stack the bars by model.

#### Scenario: Two models in one bar

- **GIVEN** a period in which two models were used
- **WHEN** bars are drawn
- **THEN** each bar is stacked by model

### Requirement: Model focus `usage.totals-model-focus`

When the user clicks a row in the models table, the system SHALL focus that model and dim the others.

#### Scenario: Focus a model

- **GIVEN** the models table is shown
- **WHEN** the user clicks a model row
- **THEN** that model stays bright and every other model is dimmed

#### Scenario: Clear focus

- **GIVEN** a model is focused
- **WHEN** the user clicks it again
- **THEN** all models are shown normally

### Requirement: Heatmap `usage.totals-heatmap`

The system SHALL draw a heatmap of the last 46 weeks as Monday-first columns, or 16 weeks in a narrow panel, with days after today left blank.

#### Scenario: Future days

- **GIVEN** today is a Wednesday
- **WHEN** the heatmap is drawn
- **THEN** the days after that Wednesday in the last column are blank

### Requirement: Heatmap period marking `usage.totals-heatmap-range`

The system SHALL mark the heatmap days that are inside the chosen period.

#### Scenario: Days inside the period

- **GIVEN** the chosen period is Last 7 days
- **WHEN** the heatmap is drawn
- **THEN** the days of that period are marked as in range

### Requirement: Sessions list `usage.totals-sessions-list`

The system SHALL list root sessions with usage in the chosen period, rolling subagent sessions into their root, and show at most the 20 largest (8 in a narrow panel).

#### Scenario: Subagent usage

- **GIVEN** a root session with a subagent that used tokens in the period
- **WHEN** Sessions is shown
- **THEN** the subagent's usage counts toward the root session

#### Scenario: Missing title

- **GIVEN** a session with no title
- **WHEN** it is listed
- **THEN** it is named "Untitled session"

### Requirement: Session block field `usage.totals-block-field`

The system SHALL draw the listed sessions as blocks whose area is proportional to their value in the chosen unit, largest at top left, coloured by the model that cost the session the most.

#### Scenario: Small blocks dropped

- **GIVEN** a block would be under 28 pixels on its shorter side
- **WHEN** the field is laid out
- **THEN** the smallest blocks are dropped until every remaining block is at least 28 pixels or three blocks remain

#### Scenario: Field height

- **GIVEN** the panel is a given width
- **WHEN** the field is laid out
- **THEN** its height is 0.46 times the width, kept between 200 and 360 pixels

### Requirement: Session selection `usage.totals-selection`

The system SHALL keep exactly one session selected in Sessions, and select the first session when the selected one leaves the field.

#### Scenario: Selected session leaves the field

- **GIVEN** the selected session is no longer in the list for the period
- **WHEN** the list reloads
- **THEN** the first session in the list is selected
