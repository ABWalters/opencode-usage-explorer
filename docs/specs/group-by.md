# Token Usage Group-by Specification

## Purpose

The main view of Token usage: one panel whose figures are grouped by agent, model or session, with a chart, a table, a focus on one row, mix bars, loading states and a narrow layout. Design reference: `docs/design/usage-views/` (frames GA1–GA9, GL1, GL2). Decision: `docs/decisions/2026-12-17-usage-panel-group-by-lens.md`.

## Requirements

### Requirement: Group by control `usage.group-control`

The system SHALL show a Group by control with the choices Agent, Model and Session at the left of the header. The panel SHALL open grouped by Agent, on the rolling Last 7 days, in tokens. There is no separate Sessions tab.

#### Scenario: First open

- **GIVEN** the panel mounts
- **WHEN** it first shows data
- **THEN** Group by is Agent, the period is Last 7 days and the unit is tokens

#### Scenario: Change the grouping

- **GIVEN** the panel is grouped by Agent
- **WHEN** the user picks Model
- **THEN** the hero, period and unit stay as they are and the chart and table show models

### Requirement: Agent attribution `usage.group-agent-attribution`

The system SHALL take the agent of each message from that message's own record, and group Totals by model, agent and time bucket in one read. A message with no agent counts under "unknown". Group by Agent totals are therefore exact per message, and equal the totals by model and by session.

#### Scenario: Agent changes inside a session

- **GIVEN** one session has messages from the agents build and plan
- **WHEN** the panel is grouped by Agent
- **THEN** each message counts under its own agent, and the agents add up to the period total

### Requirement: Subagent counting `usage.group-subagents`

In Group by Agent, the system SHALL count subagent usage under the subagent's own agent (for example explore or general). In Group by Session, the system SHALL list top-level sessions only, and SHALL roll each subagent session's usage into its top-level parent. Session rows name no agents.

#### Scenario: Explore subagent

- **GIVEN** a build session that dispatched an explore subagent costing $0.50
- **WHEN** the panel is grouped by Agent
- **THEN** the $0.50 counts under explore, not build
- **AND** when grouped by Session, the $0.50 counts in the build session's row and the subagent has no row

### Requirement: Group by Agent table `usage.group-agent-table`

The system SHALL list one row per agent, largest first, with its colour dot, its name and number of top-level sessions, a Models mix bar, the unit value, its share of the period as a bar and a percentage, and Output, Cache and the other unit's value, followed by a Total row.

#### Scenario: Agent row

- **GIVEN** the agent build used two models in the period
- **WHEN** the table is shown
- **THEN** its row shows a Models bar split between the two models, in the models' colours

### Requirement: Group by Model table `usage.group-model-table`

The system SHALL list one row per model with the same columns, and an Agents mix bar in place of the Models bar. Clicking a model row focuses it as an agent row does.

#### Scenario: Model row

- **GIVEN** the model sonnet-5-5 was used by build and plan
- **WHEN** the table is shown
- **THEN** its Agents bar shows the split between build and plan in the agents' colours

### Requirement: Group by Session list `usage.group-session-list`

The system SHALL list the top-level sessions with usage in the period, largest first, at most 20 (8 in a narrow panel), each with a rank, a colour dot for its main model, its title ("Untitled session" when it has none), its date, a bar relative to the largest and its value, and SHALL say how many of how many are shown. Selecting a row highlights its share in the chart and opens its detail below the list. Exactly one session is selected; when the selected one leaves the list the first is selected.

#### Scenario: Selected session

- **GIVEN** a session worth 19% of the period is selected
- **WHEN** the chart is drawn
- **THEN** its share of each day is highlighted, the rest is grey, and the readout says "Selected" with its value and "19% of the period"

### Requirement: Session by agent split `usage.group-session-by-agent`

The system SHALL give the session detail a By agent tab that lists, for the selected top-level session and its subagent sessions, each agent's value, share bar and percentage. The tab opens first when the session has subagents; otherwise Cost drivers opens first and By agent is disabled.

#### Scenario: Session with an explore subagent

- **GIVEN** a session whose messages are 99% build and 1% explore
- **WHEN** its detail opens
- **THEN** By agent is the first tab and lists build 99% and explore 1%

### Requirement: Focus and share chip `usage.group-focus`

When the user clicks an agent or model row, the system SHALL focus it: the hero shows its figure, a chip under the hero names it with "<n>% of <period total> in this period" and a clear button, the other rows and the chart segments of other groups dim, and the chart readout lists the focused group. Clicking the row again, or the chip's clear button, removes the focus. A change of group-by, period or unit clears it.

#### Scenario: Focus an agent

- **GIVEN** the table is grouped by Agent
- **WHEN** the user clicks the explore row
- **THEN** the hero shows explore's total, the chip reads "explore · 6% of $12.3 in this period", and the other rows dim

### Requirement: Chart stacking `usage.group-chart-stack`

The system SHALL stack the bars by the current grouping: by agent in Group by Agent, by model in Group by Model, and as the selected session against the rest in Group by Session.

#### Scenario: Group by Agent

- **GIVEN** the panel is grouped by Agent
- **WHEN** the chart is drawn
- **THEN** each day's bar is stacked by agent

### Requirement: Mix bars `usage.group-mix-bars`

The system SHALL draw each mix bar as one horizontal stacked bar of equal width in every row, split by the row's value in the unit shown, with a legend in the section head naming the segment colours. The bars show shape, not a figure, and hovering a segment SHALL name it and its share.

#### Scenario: Unit change

- **GIVEN** a mix bar in tokens
- **WHEN** the unit changes to cost
- **THEN** the segments are re-split by cost

### Requirement: Loading a period `usage.group-loading`

While a period, group-by or unit change loads, the system SHALL keep the previous figures visible and dim them to 55%, and SHALL show the token-stack animation (design GL1: token blocks fall into each day column and stack into bars, then clear) over the chart, with the readout "Counting tokens for <dates>…". On the first load, with no figures yet, it SHALL show the scrambling hero, an empty axis, the animation and no table. The loading placeholder rules of `loading.md` apply.

#### Scenario: Step a period

- **GIVEN** a period is shown
- **WHEN** the user steps back and the read takes longer than the placeholder delay
- **THEN** the old figures dim, the token stack plays over the chart and the readout names the new dates

### Requirement: Reduced motion `usage.group-reduced-motion`

When the user prefers reduced motion, the system SHALL stop every loading animation and show a still, dimmed token-stack shape instead. The only timer-driven animation is the hero scramble, which also stops.

#### Scenario: Reduced motion

- **GIVEN** the user prefers reduced motion
- **WHEN** a period loads
- **THEN** the chart shows a still, dimmed stack and nothing moves

### Requirement: Narrow layout `usage.group-narrow`

When the panel is 420 px wide, the system SHALL keep the group-by control, hero, period pill and chart, and SHALL drop the table's Mix, Output and Cache columns and the legend. The focus chip wraps under the period pill. Tables keep the name, the value and the share.

#### Scenario: Narrow focus

- **GIVEN** the panel is 420 px wide and an agent is focused
- **WHEN** the panel is shown
- **THEN** the Mix, Output and Cache columns and the legend are not shown, and the chip sits on its own line under the pill
