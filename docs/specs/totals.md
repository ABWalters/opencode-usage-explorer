# Token Usage Totals Specification

## Purpose

The usage total for a chosen period in Token usage, the period choices and how they step, and the bars. How the figures are grouped (model or session), the day selection and the breakdown tables are in `group-by.md`.

## Requirements

### Requirement: Optional subscription API estimate `usage.subscription-api-estimate`

When `fillApiPricing` is enabled on the selected machine, the Model view SHALL include verified
subscription API-equivalent estimates in its Cost basis while preserving recorded costs.

#### Scenario: Mixed routes on one model

- **GIVEN** one exact OpenAI model in the requested scope has a paid API message, a zero-cost
  message with a verified ChatGPT subscription route, and a zero-cost message with no verifiable
  route
- **WHEN** estimates are enabled and the scope is shown
- **THEN** the recorded amount includes the paid message as before
- **AND** only the verified subscription message can add to the estimate
- **AND** the message with no verifiable route is counted separately

#### Scenario: Claude Agent route is unknown

- **GIVEN** an eligible-looking zero-cost Claude Agent message has persisted external login metadata
- **WHEN** estimates are enabled and the scope is shown
- **THEN** the message is counted as unknown because the metadata does not establish whether it
  used a subscription
- **AND** Claude rates are not requested or estimated

#### Scenario: No usable estimate

- **GIVEN** estimates are enabled but no qualifying message in the scope has a usable rate
- **WHEN** the scope is shown
- **THEN** the estimate is unavailable, not shown as a zero-dollar charge

#### Scenario: Estimates disabled

- **GIVEN** estimates are disabled
- **WHEN** the user opens a usage view
- **THEN** no estimate is shown and no pricing request is made

#### Scenario: One Model Cost column in either unit

- **GIVEN** estimates are enabled and the Model table is shown in either Tokens or Cost mode
- **WHEN** a model has at least one priced verified subscription message
- **THEN** its single Cost column shows recorded cost plus that model's API-equivalent estimate,
  marked with an asterisk and an accessible split disclosure
- **AND** a model with no priced messages shows recorded cost or an unavailable marker, never a
  fabricated zero-dollar estimate

#### Scenario: Model Cost ranking and shares agree

- **GIVEN** Cost mode has a mixture of recorded and priced model usage
- **WHEN** the Model table and hero are shown
- **THEN** Model ranking, shares, share strip, hero and footer use the same sum of recorded cost and
  available priced estimates
- **AND** a completely unpriced zero-cost row sorts last and has no percentage
- **AND** pending, unavailable or disabled pricing uses recorded-cost fallback for that whole basis
- **AND** the chart and By agent values and shares remain recorded-only

#### Scenario: Pricing scope follows day and agent but not model-row focus

- **GIVEN** a range, selected day, or active agent focus is shown
- **WHEN** per-model estimates load
- **THEN** one bounded request covers exactly that range/day and agent scope, including a real Other
  agent/model bucket only when present
- **AND** model focus picks its row from the shared result without narrowing or refetching estimates

#### Scenario: Standalone model and agent cross-filtering

- **GIVEN** standalone has uncapped recorded aggregates for displayed model and agent groups
- **WHEN** subscription estimates are enabled in the Model view
- **THEN** the Cost table, hero, rank and shares use recorded values plus available estimates for the
  selected cross-filter
- **AND** a real Other group and synthetic overflow group remain distinct
- **AND** provider-qualified model identities remain distinct even when display labels match
- **AND** the daily chart and By agent cost remain recorded-only

#### Scenario: Standalone exact totals exceed the chart cap

- **GIVEN** standalone omits older chart buckets or folds groups to keep chart data bounded
- **WHEN** subscription estimates are enabled
- **THEN** pricing uses uncapped model×agent recorded aggregates associated with the displayed parent
  groups
- **AND** chart omission does not truncate the exact Model Cost table or ranking
- **AND** choosing an omitted day refetches only that clipped day within the parent period and
  preserves its parent grouping

#### Scenario: Standalone recorded report stays unchanged

- **GIVEN** standalone pricing is enabled
- **WHEN** the exact report or CLI report is shown
- **THEN** recorded amounts in the report table, CLI text and JSON v1 remain unchanged
- **AND** any optional aggregate estimate is separate from those recorded amounts
- **AND** the filter comparison uses recorded sums for both numerator and denominator with a
  consistent recorded-cost label

#### Scenario: Pricing state is explained on demand

- **GIVEN** pricing is pending, partially covered, unavailable or disabled
- **WHEN** the user opens a Cost info control or a row amount
- **THEN** the disclosure explains the recorded fallback or recorded/estimated split and excluded
  usage as applicable
- **AND** pending uses a loading indicator, while rate failure uses one warning icon at the hero Cost
  surface and no warning banner
- **AND** the Model hero has no separate raw-count estimate caption

### Requirement: Fast mode API estimate `usage.fast-mode-estimate`

OpenCode records OpenAI Fast mode as a model id with a `-fast` suffix, such as `gpt-6-luna-fast`.
OpenAI calls the `priority` service tier Fast mode. The system SHALL price a `-fast` id at its base
model's standard rates, multiplied by the single `priority` factor for text that models.dev lists
for that base model. The system SHALL NOT assume a factor. A `-fast` id without such a factor SHALL
stay unpriced.

#### Scenario: Fast variant with a listed factor

- **GIVEN** a verified subscription message recorded for `gpt-6-luna-fast`
- **AND** models.dev lists one `priority` text factor of 2 for `gpt-6-luna`
- **WHEN** the estimate is computed
- **THEN** the message is priced at twice `gpt-6-luna` standard rates, which match OpenAI's Fast
  prices for that model

#### Scenario: Long context and cache rates scale with the factor

- **GIVEN** a Fast message whose input, cached input and cache-write tokens total more than 272,000
- **WHEN** the estimate is computed
- **THEN** the base model's long-context rates are chosen from the unscaled total
- **AND** the factor then multiplies the input, output, cache read and cache write rates it selected
- **AND** a nonzero cache write is priced only when the base model has one write rate, as for
  standard messages

#### Scenario: No listed factor

- **GIVEN** a `-fast` id whose base model has no single `priority` factor, or no catalog entry
- **WHEN** the estimate is computed
- **THEN** the message is counted as unpriced
- **AND** it is never estimated at base rates

#### Scenario: Other ids are unchanged

- **GIVEN** a model id without the `-fast` suffix
- **WHEN** the estimate is computed
- **THEN** it is priced from its own catalog entry with no factor, as before

### Requirement: Totals hero and stats `usage.totals-hero`

The system SHALL show the total for the chosen period and unit as the hero, with the peak, active-bucket count and average of the period's bars.

#### Scenario: Period with no usage

- **GIVEN** the chosen period holds no usage
- **WHEN** Totals is shown
- **THEN** the panel shows an empty-range message naming the period instead of bars

#### Scenario: Model Cost hero and recorded chart summary

- **GIVEN** the Model view is in Cost mode
- **WHEN** the chart and hero are shown
- **THEN** the hero follows selected day, model and agent using the Model Cost basis
- **AND** the daily chart bars and its centered recorded-total, daily-average and dated-peak figures
  use recorded cost only
- **AND** the chart keeps an accessible name without a visible chart heading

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
- **AND** both Model and Agent tables keep Tokens second and Cost last in either unit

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
