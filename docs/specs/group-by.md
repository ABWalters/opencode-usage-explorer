# Token Usage Group-by Specification

## Purpose

The main view of Token usage: one panel whose figures are grouped by model or by session. The Model view has a period chart, a day selection, a filter line, a donut and two breakdown tables (by model and by agent) that filter each other, plus loading states and a narrow layout. The Session view has a day strip, a block map of the largest sessions, a ranked list and the selected session's detail. Design reference: `docs/design/usage-views/` (round 3 and Final, `NOTES.md`). Decision: `docs/decisions/2026-12-17-usage-panel-group-by-lens.md`.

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

Clicking a bar of the chart SHALL select its day (or its hour, for Last 24 hours). Clicking a day of the Session view's strip SHALL select it too (see `usage.session-strip`). The other bars fade, and the hero, the donut and both tables show that day only. Clicking the selected bar again, pressing Escape or pressing the chip's × clears the selection. The selection is kept while the user switches between Model and Session. Stepping to another period, or changing the period, clears it. Selecting a day reads no new data: it filters the Totals slices already loaded.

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

The system SHALL show a filter line under the hero in both views. It shows a chip for the selected day (with its × clear button), in the Model view also a chip for the focused row (with its × clear button), then the shown figure against the period: "<shown> of <period> · <n>% of the period". With nothing selected it says how to narrow down: "Whole period · select a day or a row to narrow down" in the Model view, and "Whole period · select a day to see its sessions" in the Session view. The line keeps its height either way.

#### Scenario: Day and focus

- **GIVEN** Wed is selected and explore is focused
- **WHEN** the filter line is shown
- **THEN** it reads with a Wed chip, an explore chip, and the explore figure for Wed against the period

#### Scenario: Day in the Session view

- **GIVEN** Group by Session with Wed selected
- **WHEN** the filter line is shown
- **THEN** it reads with a Wed chip and Wed's total against the period, and the hero shows Wed's total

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

The system SHALL stack the bars by model in Group by Model. In Group by Session the day strip is not stacked (see `usage.session-strip`).

#### Scenario: Group by Model

- **GIVEN** the panel is grouped by Model
- **WHEN** the chart is drawn
- **THEN** each day's bar is stacked by model

Group by Session list `usage.group-session-list`

The system SHALL list the top-level sessions with usage in the period, largest first, at most 20 (8 in a narrow panel), each with a rank, a colour dot for its main model, its title ("Untitled session" when it has none), its date, a bar relative to the largest and its value, and SHALL say how many of how many are shown. Selecting a row, or a block of the map, opens its detail below the list. Exactly one session is selected; when the selected one leaves the list the first is selected.

#### Scenario: Selected session

- **GIVEN** a session worth 19% of the period is selected
- **WHEN** the list is drawn
- **THEN** its row is marked as selected and its block in the map is outlined

### Requirement: Session day strip `usage.session-strip`

In Group by Session, the system SHALL show a strip above the map with one bar per day of the period (one per hour for Last 24 hours). Each bar's height is its total in the unit shown. The head names the unit and the bar ("Tokens per day") and gives the period's average and peak bar. Clicking a day bar SHALL select that day as in the Model view (`usage.model-day-select`); clicking the selected bar again, pressing Escape or the chip's × clears it. An hour bar has no session split, because the sessions read counts per day, so its bars SHALL NOT select. While a period loads, the token stack SHALL play over the strip (`usage.group-loading`).

#### Scenario: Select a day in the strip

- **GIVEN** Group by Session shows the whole period
- **WHEN** the user clicks Thu
- **THEN** Thu's bar stays bright, the other bars fade, the hero shows Thu's total, the filter line shows a Thu chip, and the map lays out Thu's sessions

### Requirement: Session strip hover `usage.session-strip-hover`

Hovering a day bar SHALL darken that bar, light the blocks of the sessions with usage that day in the map and fade the other blocks to 30%. The head SHALL name the day, its total and "its sessions are lit", then say what a click does: "click to select", or "click to clear" on the selected day. The head SHALL NOT give a session count, because a session too small to draw is dropped from the map.

#### Scenario: Hover Thu

- **GIVEN** the whole period is shown
- **WHEN** the user hovers Thu
- **THEN** Thu's bar darkens, the blocks of Thu's sessions stay bright and the head reads "Thu 10 Dec · $9.87 · its sessions are lit · click to select"

### Requirement: Session block map `usage.session-map`

In Group by Session, the system SHALL draw the largest sessions with usage in the period as blocks packed in rows in a field the panel's width, so that each block's area is its share of the metric (tokens or cost). The candidates are the top 20 sessions by the metric (8 in a narrow panel). A block too small to read is dropped, and the note says how many of how many are drawn ("Top 11 of 13 sessions · last 7 days · block area = cost"). Each block shows its session title, its value and its start date, tinted by its main model. A click on a block SHALL open that session's detail. Usage is the session's own with its subagents included, as in the list.

#### Scenario: Whole period

- **GIVEN** 13 sessions have usage in the last 7 days and the panel is wide
- **WHEN** Group by Session is shown
- **THEN** the map draws the largest blocks that fit, and its note reads "Top N of 13 sessions · last 7 days · block area = tokens" or "cost"

### Requirement: Session map on a selected day `usage.session-map-day`

With a day selected, the system SHALL re-lay the map with the sessions that had usage that day, each sized by what it used that day (from its per-day usage in the sessions read). The note SHALL read "Largest sessions on <day> · block area = <metric>". The day's usage that the drawn sessions do not account for SHALL show as one dashed block named "Other sessions" when it is more than 0.5% of the day's total. That block is not clickable. The remainder never goes below zero.

#### Scenario: Other sessions on a day

- **GIVEN** Fri is selected and its total is $4.56 more than the drawn sessions' Friday usage
- **WHEN** the map is drawn
- **THEN** one dashed "Other sessions" block shows $4.56, and clicking it does nothing

#### Scenario: Drawn sessions above the day's total

- **GIVEN** the drawn sessions' usage on a day adds up to more than the day's total
- **WHEN** the map is drawn
- **THEN** no "Other sessions" block is shown, and no block has a negative value

Session breakdown tab `usage.group-session-by-agent`

The session detail's first tab is Breakdown, which shows the Model view's donut and tables for the selected session and its subagents. It is specified in `usage.session-breakdown`. It opens first when the session used more than one model or agent (see `usage.session-breakdown-visible`); otherwise Cost drivers opens first.

#### Scenario: Session with an explore subagent

- **GIVEN** a session whose messages are 99% build and 1% explore, on two models
- **WHEN** its detail opens
- **THEN** Breakdown is the first tab and its By agent table lists build 99% and explore 1%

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

When the panel is 420 px wide, the system SHALL keep the group-by control, hero, period pill, filter line and chart (or, in Group by Session, the day strip and the map), SHALL stack the donut above By model, and SHALL drop the Output and Cache columns. The focus chip wraps under the filter line. Tables keep the name, the value and the share.

#### Scenario: Narrow focus

- **GIVEN** the panel is 420 px wide and an agent is focused
- **WHEN** the panel is shown
- **THEN** the donut stacks above the table, the Output and Cache columns are not shown, and the chip sits on its own line
