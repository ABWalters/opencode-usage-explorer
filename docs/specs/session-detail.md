# Token Usage Session Detail Specification

## Purpose

The detail shown for a selected session in Token usage: its tabs, its Breakdown by model and agent, how its cost is split across token types, and the subagent timeline that shows when each agent ran and what it used.

## Requirements

### Requirement: Session detail tabs `usage.session-tabs`

The system SHALL show the selected session's detail under the session list with the tabs Breakdown, Cost drivers, Timeline and Tool calls, disabling a tab that has nothing to show. The tabs share the panel's own tab style, with equal slots, so the highlight always sits under the active tab. Breakdown opens first when the session used more than one model or agent; otherwise Cost drivers does (see `usage.session-breakdown-visible`).

#### Scenario: Tab availability

- **GIVEN** a session with one day and no subagents
- **WHEN** the detail is shown
- **THEN** the Timeline tab is disabled

#### Scenario: Keyboard navigation

- **GIVEN** the detail tabs have focus
- **WHEN** the user presses an arrow, Home or End key
- **THEN** focus moves between enabled tabs, wrapping at the ends

### Requirement: Session breakdown `usage.session-breakdown`

The system SHALL give the session detail a Breakdown tab, first among the tabs, that shows the same donut, By model table and By agent table as the Model view (see `usage.model-donut`, `usage.group-model-table` and `usage.group-agent-table`). The tables are built from the session's own slices (see `usage.session-slices`), so they cover the whole session tree: subagent usage counts under its own agent. The donut is captioned "This session", or with the selected day's date when a day is selected. The tab uses the same columns as the Model view and drops them at the same narrow width. When the selected day has usage that the slices left out (their bounds drop old days whole), the tab SHALL show a short note that the day is too large to list, and the tables and donut leave it out.

#### Scenario: Session on two models

- **GIVEN** a session whose messages are 99% claude-opus and 1% gemini-flash
- **WHEN** its detail opens
- **THEN** Breakdown is the first tab and its By model table lists claude-opus 99% and gemini-flash 1%

#### Scenario: Narrow panel

- **GIVEN** the panel is 420 px wide
- **WHEN** the Breakdown tab is shown
- **THEN** the donut stacks above By model and the Output and Cache columns drop

### Requirement: Session breakdown visibility `usage.session-breakdown-visible`

The system SHALL enable the Breakdown tab only when the session used more than one model or more than one agent. Otherwise the tab is disabled, as any tab with nothing to show, and Cost drivers opens first.

#### Scenario: One model and one agent

- **GIVEN** a session that used one model and one agent
- **WHEN** its detail opens
- **THEN** the Breakdown tab is disabled and Cost drivers opens first

#### Scenario: Two agents on one model

- **GIVEN** a session that used one model through a build and an explore agent
- **WHEN** its detail opens
- **THEN** the Breakdown tab is enabled and opens first

### Requirement: Session breakdown day `usage.session-breakdown-day`

With a day selected in the Session view, the system SHALL scope the Breakdown tab to that day: its donut and both tables use only that day's usage, and their headings name the day ("By model · Wed 16 Dec"). A day the session did not use shows zeros.

#### Scenario: Day selected

- **GIVEN** Wed 16 Dec is selected and the session used two models on that day
- **WHEN** its Breakdown tab is shown
- **THEN** the donut is captioned "Wed 16 Dec" and the tables show only Wed's usage

### Requirement: Session breakdown cross-filter `usage.session-breakdown-cross`

The system SHALL filter the Breakdown tab's tables by a clicked row as the Model view does (see `usage.model-cross-filter`): a row focuses the other table and the donut, and clicking it again clears the focus. The focus clears when another session is opened.

#### Scenario: Focus an agent

- **GIVEN** the session used the build and explore agents on two models
- **WHEN** the user clicks the explore row of By agent
- **THEN** By model shows only the models explore used, and the donut shows only those arcs

### Requirement: Session detail day line `usage.session-detail-day`

With a day selected, the system SHALL show the session's cost on that day as the detail's large figure, with its tokens and "on" and the day's name. The figures come from the session's day list, not from the slices, so they stay whole when the slice bounds drop that day; a day the session did not use shows zero. When the session spans several days, a line under it SHALL read "of $X in the whole session". Without a selected day, the figure is the whole session's, and the in-range line of the period, if it differs, shows as before.

#### Scenario: Session spans several days

- **GIVEN** Fri 11 Dec is selected, the session spent $4.56 that day and $7.89 over its life
- **WHEN** its detail opens
- **THEN** the figure reads "$4.56", the line reads "on Fri 11 Dec" and a line below reads "of $7.89 in the whole session"

#### Scenario: Session on one day

- **GIVEN** the session used only one day, and that day is selected
- **WHEN** its detail opens
- **THEN** no whole-session line shows

### Requirement: Cost drivers `usage.session-cost-drivers`

The system SHALL split a session's cost across output (reasoning included), cache write, cache read and input, in proportion to each token type's price, scaled so the parts add up to the session's recorded cost.

#### Scenario: Model with a listed price

- **GIVEN** a model with a listed price per token type
- **WHEN** its usage is split
- **THEN** each token type is weighted by that model's listed price

#### Scenario: Model without a listed price

- **GIVEN** a model with no listed price
- **WHEN** its usage is split
- **THEN** the price ratios input 1, output 5, cache read 0.1 and cache write 1.25 are used

#### Scenario: Drivers order

- **GIVEN** the four drivers have costs
- **WHEN** they are listed
- **THEN** the largest cost comes first

### Requirement: Timeline lanes `usage.session-lanes`

The system SHALL draw the session's agents as lanes over one shared time axis, with the root session first and each subagent after its parent, siblings in start order.

#### Scenario: Subagent span

- **GIVEN** a subagent that sent messages in range
- **WHEN** its lane is drawn
- **THEN** its bar runs from its first message to the end of its last

#### Scenario: Subagent without messages

- **GIVEN** a subagent that sent no messages in range
- **WHEN** its lane is drawn
- **THEN** it shows as a dashed marker at its dispatch point

### Requirement: Root activity strip `usage.session-root-strip`

The system SHALL draw the root session's own messages as a strip of 48 columns above the lanes, each column scaled to its share of the busiest column.

#### Scenario: Quiet column

- **GIVEN** a column with no messages
- **WHEN** the strip is drawn
- **THEN** that column is empty

### Requirement: Subagent bars `usage.session-subagent-bars`

The system SHALL colour each subagent bar by its main model (the one it spent most on), show the agent's initial on the bar's start, and size its thickness between 4 and 14 pixels by its usage in the active unit.

#### Scenario: Busiest subagent

- **GIVEN** several subagents
- **WHEN** their bars are drawn
- **THEN** the subagent with the most usage is 14 pixels thick

### Requirement: Idle gaps `usage.session-idle-gaps`

The system SHALL squeeze each pause longer than 20 minutes in which nothing in the session ran into a hatched marker labelled "idle" with its duration, giving each marker at most 5% of the axis width.

#### Scenario: Short pause

- **GIVEN** a pause of 20 minutes or less
- **WHEN** the axis is drawn
- **THEN** the pause is drawn at its true length

#### Scenario: Long pause

- **GIVEN** a pause of 8 hours 12 minutes with nothing running
- **WHEN** the axis is drawn
- **THEN** it is drawn as a marker labelled "idle 8h 12m" no wider than 5% of the axis

### Requirement: Idle gaps total width `usage.session-idle-total`

The system SHALL give all idle markers together at most 30% of the axis width.

#### Scenario: Many pauses

- **GIVEN** more pauses than fit into 30% of the axis
- **WHEN** the axis is drawn
- **THEN** the markers together take no more than 30% of its width

### Requirement: Nested subagents `usage.session-nested`

The system SHALL indent a nested subagent's lane under its parent and join it by a thin line to the point on the parent's lane where it was dispatched.

#### Scenario: Dispatch point

- **GIVEN** a nested subagent dispatched during its parent's run
- **WHEN** its lane is drawn
- **THEN** the connector meets the parent's lane at the dispatch time

### Requirement: Subagent fold `usage.session-fold`

The system SHALL show all subagent lanes when the session has 12 or fewer subagents, and otherwise fold nested lanes behind a "+n" chip on their parent.

#### Scenario: Many subagents

- **GIVEN** a session with 13 subagents
- **WHEN** the timeline is drawn
- **THEN** nested lanes are folded behind "+n" chips on their parents

### Requirement: Open a folded lane `usage.session-fold-open`

When the user clicks a "+n" chip, the system SHALL show the nested lanes under that parent.

#### Scenario: Open a folded lane

- **GIVEN** a folded "+n" chip
- **WHEN** the user clicks it
- **THEN** the nested lanes under that parent are shown

### Requirement: Timeline card `usage.session-card`

The system SHALL show the hovered or clicked lane's card with the agent, title, model, usage in the active unit, share of the session, and run time with its start time for a subagent.

#### Scenario: Subagent that sent nothing in range

- **GIVEN** a subagent with no messages in range
- **WHEN** its card is shown
- **THEN** it says "sent nothing in range"

### Requirement: Summary loaded on selection `usage.session-load-summary`

When a session is selected, the system SHALL load only its summary (drivers, agents, idle gaps, days and day slices, see `usage.session-slices`), not its messages.

#### Scenario: Very large session

- **GIVEN** a session with more than 300 subagents
- **WHEN** its summary is loaded
- **THEN** the largest 300 (with their ancestors) are listed and the totals still cover all of them

### Requirement: Day loaded on pick `usage.session-load-day`

When a day of a multi-day session is picked, the system SHALL load that day's figures, showing a loading state until they arrive.

#### Scenario: Picking a day

- **GIVEN** a session that spans several days
- **WHEN** the user picks a day in the ribbon
- **THEN** that day's timeline is requested from the server and shown when it arrives
