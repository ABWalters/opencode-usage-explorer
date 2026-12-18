# Token Usage Group-by Specification

## Purpose

The main view of Token usage: one panel whose figures are grouped by model or by session. The Model view has a period chart, a day selection, a filter line, a donut and two breakdown tables (by model and by agent) that filter each other, plus loading states and a narrow layout. The Session view lists top-level sessions. Design reference: `docs/design/usage-views/` (round 3 and Final, `NOTES.md`). Decision: `docs/decisions/2026-12-17-usage-panel-group-by-lens.md`.

## Requirements

### Requirement: Group by control `usage.group-control`

The system SHALL show a Group by control with the choices Model and Session, in that order, at the left of the header. The panel SHALL open grouped by Model, on the rolling Last 7 days, in tokens. There is no separate Sessions tab, and there is no Agent grouping: agents appear in the By agent table of the Model view.

#### Scenario: First open

- **GIVEN** the panel mounts
- **WHEN** it first shows data
- **THEN** Group by is Model, the period is Last 7 days and the unit is tokens

#### Scenario: Change the grouping

- **GIVEN** the panel is grouped by Model with a day selected
- **WHEN** the user picks Session
- **THEN** the hero, period and unit stay as they are, the sessions list shows, and the selected day is kept for when Model is picked again

### Requirement: Agent attribution `usage.group-agent-attribution`

The system SHALL take the agent of each message from that message's own record, and group Totals by model, agent and time bucket in one read. A message with no agent counts under "unknown". The By agent totals are therefore exact per message, and equal the totals by model and by session.

#### Scenario: Agent changes inside a session

- **GIVEN** one session has messages from the agents build and plan
- **WHEN** the Model view is shown
- **THEN** each message counts under its own agent, and the agents add up to the period total

### Requirement: Subagent counting `usage.group-subagents`

In the By agent table, the system SHALL count subagent usage under the subagent's own agent (for example explore or general). In Group by Session, the system SHALL list top-level sessions only, and SHALL roll each subagent session's usage into its top-level parent. Session rows name no agents.

#### Scenario: Explore subagent

- **GIVEN** a build session that dispatched an explore subagent costing $0.50
- **WHEN** the Model view is shown
- **THEN** the $0.50 counts under explore, not build
- **AND** when grouped by Session, the $0.50 counts in the build session's row and the subagent has no row

### Requirement: By agent table `usage.group-agent-table`

The system SHALL list the agents in a By agent table below By model, one row per agent, largest first, with its colour dot, its name, its share of the table as a bar and a percentage, and the unit value, Output, Cache and the other unit's value, followed by a Total row. The name shows the agent's number of top-level sessions in the period, and hides it while a day is selected.

#### Scenario: Agent row

- **GIVEN** the agent build has 10 sessions in the period
- **WHEN** no day is selected
- **THEN** its row reads "build" with "10 sessions" beside it
- **AND** when a day is selected, the count is hidden

### Requirement: By model table `usage.group-model-table`

The system SHALL list the models in a By model table, one row per model, largest first, with the same columns as By agent and no session count. It sits right of the donut (see `usage.model-donut`).

#### Scenario: Model row

- **GIVEN** the model sonnet-5-5 was used in the period
- **WHEN** the table is shown
- **THEN** its row shows its value, share and Output, Cache and other-unit figures, with no mix bar

### Requirement: Model view cross-filter `usage.model-cross-filter`

Clicking a row of one table SHALL focus that row: the row stays lit, the other rows of its own table dim, and the other table and the chart narrow to it. A table is never filtered by its own focus. A focus on an agent narrows the chart and the By model table to that agent; a focus on a model narrows the By agent table to that model and dims the other models' segments in the chart. Clicking the focused row again clears the focus. A change of group, period or unit clears it.

#### Scenario: Focus an agent

- **GIVEN** the Model view shows the whole period
- **WHEN** the user clicks the explore row of By agent
- **THEN** the chart and By model show explore only, the other agent rows dim, and the filter line names explore

#### Scenario: Focus a model

- **GIVEN** the Model view shows the whole period
- **WHEN** the user clicks a model row
- **THEN** By agent shows only the agents that used that model, and the other models dim in the chart

### Requirement: Selected day `usage.model-day-select`

Clicking a bar of the chart SHALL select its day (or its hour, for Last 24 hours). The other bars fade, and the hero, the donut and both tables show that day only. Clicking the selected bar again, pressing Escape or pressing the chip's × clears the selection. The selection is kept while the user switches between Model and Session. Stepping to another period, or changing the period, clears it. Selecting a day reads no new data: it filters the Totals slices already loaded.

#### Scenario: Select a day

- **GIVEN** the whole period is shown
- **WHEN** the user clicks Wed
- **THEN** Wed stays bright, the other days fade, the hero shows Wed's total and the filter line shows a Wed chip with its share of the period

#### Scenario: Clear a day

- **GIVEN** Wed is selected
- **WHEN** the user presses Escape
- **THEN** the whole period is shown again and no request is made

#### Scenario: Stepping clears the day

- **GIVEN** Wed is selected
- **WHEN** the user steps the period back
- **THEN** the selection clears and the new period loads

### Requirement: Day hover card `usage.model-day-hover`

Hovering a bar SHALL show a card beside it with that day's models, each with its value and share, and a footer saying what a click does: "Click to show only this day" when no day is selected, "Click to show the whole period" on the selected day, and "Click to show this day instead" on another day while one is selected. While a day is selected, the hovered bar comes back to near full strength.

#### Scenario: Hover another day

- **GIVEN** Wed is selected
- **WHEN** the user hovers Fri
- **THEN** the card lists Fri's models and its footer reads "Click to show this day instead"

### Requirement: Filter line `usage.model-filter-line`

The system SHALL show a filter line under the hero in the Model view. It shows a chip for the selected day (with its × clear button) and a chip for the focused row (with its × clear button), then the shown figure against the period: "<shown> of <period> · <n>% of the period". With nothing selected it says how to narrow down. The line keeps its height either way.

#### Scenario: Day and focus

- **GIVEN** Wed is selected and explore is focused
- **WHEN** the filter line is shown
- **THEN** it reads with a Wed chip, an explore chip, and the explore figure for Wed against the period

### Requirement: Chart readout `usage.model-readout`

The readout above the chart SHALL name the period, and its total, then the average bar ("avg … a day", or "an hour" for hourly bars) and the peak bar. When an agent is focused, the name reads "<agent> · <period>" with that agent's total. It describes the period, not the hovered bar.

#### Scenario: Focused agent

- **GIVEN** explore is focused in Last 7 days
- **WHEN** the readout is shown
- **THEN** it reads "explore · Last 7 days" with explore's total and its average and peak

### Requirement: Model donut `usage.model-donut`

The system SHALL always show a donut of the model split to the left of the By model table. It shows the period's split, captioned with the period's name, or the selected day's split, captioned with its date. Its arcs follow the table's rows, and a focused row keeps its arc lit. Below 480 px wide the donut stacks above the table.

#### Scenario: Donut with a selected day

- **GIVEN** Wed is selected
- **WHEN** the Model view is shown
- **THEN** the donut shows Wed's split and is captioned "Wed 16 Dec"

Chart stacking `usage.group-chart-stack`

The system SHALL stack the bars by the current grouping: by model in Group by Model, and as the selected session against the rest in Group by Session.

#### Scenario: Group by Model

- **GIVEN** the panel is grouped by Model
- **WHEN** the chart is drawn
- **THEN** each day's bar is stacked by model

Group by Session list `usage.group-session-list`

The system SHALL list the top-level sessions with usage in the period, largest first, at most 20 (8 in a narrow panel), each with a rank, a colour dot for its main model, its title ("Untitled session" when it has none), its date, a bar relative to the largest and its value, and SHALL say how many of how many are shown. Selecting a row highlights its share in the chart and opens its detail below the list. Exactly one session is selected; when the selected one leaves the list the first is selected.

#### Scenario: Selected session

- **GIVEN** a session worth 19% of the period is selected
- **WHEN** the chart is drawn
- **THEN** its share of each day is highlighted, the rest is grey, and the readout says "Selected" with its value and "19% of the period"

Session by agent split `usage.group-session-by-agent`

The system SHALL give the session detail a By agent tab that lists, for the selected top-level session and its subagent sessions, each agent's value, share bar and percentage. The tab opens first when the session has subagents; otherwise Cost drivers opens first and By agent is disabled.

#### Scenario: Session with an explore subagent

- **GIVEN** a session whose messages are 99% build and 1% explore
- **WHEN** its detail opens
- **THEN** By agent is the first tab and lists build 99% and explore 1%

Loading a period `usage.group-loading`

While a period, group-by or unit change loads, the system SHALL keep the previous figures visible and dim them to 55%, and SHALL show the token-stack animation (design GL1: token blocks fall into each day column and stack into bars, then clear) over the chart, with the readout "Counting tokens for <dates>…". On the first load, with no figures yet, it SHALL show the scrambling hero, an empty axis, the animation and no table. The loading placeholder rules of `loading.md` apply.

#### Scenario: Step a period

- **GIVEN** a period is shown
- **WHEN** the user steps back and the read takes longer than the placeholder delay
- **THEN** the old figures dim, the token stack plays over the chart and the readout names the new dates

Reduced motion `usage.group-reduced-motion`

When the user prefers reduced motion, the system SHALL stop every loading animation and show a still, dimmed token-stack shape instead. The only timer-driven animation is the hero scramble, which also stops.

#### Scenario: Reduced motion

- **GIVEN** the user prefers reduced motion
- **WHEN** a period loads
- **THEN** the chart shows a still, dimmed stack and nothing moves

### Requirement: Narrow layout `usage.group-narrow`

When the panel is 420 px wide, the system SHALL keep the group-by control, hero, period pill, filter line and chart, SHALL stack the donut above By model, and SHALL drop the Output and Cache columns. The focus chip wraps under the filter line. Tables keep the name, the value and the share.

#### Scenario: Narrow focus

- **GIVEN** the panel is 420 px wide and an agent is focused
- **WHEN** the panel is shown
- **THEN** the donut stacks above the table, the Output and Cache columns are not shown, and the chip sits on its own line
