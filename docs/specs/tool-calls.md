# Token Usage Tool Calls Specification

## Purpose

The Tool calls tab of a session's detail in Token usage: which tools and shell commands a session used, how long they ran and how large their results were, so the user can see where a session's time and context went. Subagent dispatches are shown beside the tools, never ranked among them. How calls are grouped and labelled is in `tool-calls-grouping.md`.

## Requirements

### Requirement: Tool calls tab availability `usage.calls-tab`

The system SHALL enable the Tool calls tab only when the selected session has at least one tool call.

#### Scenario: Session without tool calls

- **GIVEN** the selected session has no tool calls
- **WHEN** the detail tabs are shown
- **THEN** the Tool calls tab is disabled

### Requirement: Metric switch `usage.calls-metric`

The system SHALL offer a Tokens, Time and Calls measure selector that sets the order and value
emphasized in the call breakdown.

#### Scenario: Tokens is the default

- **GIVEN** the Tool calls tab opens
- **WHEN** its measure is first shown
- **THEN** Tokens is selected

#### Scenario: Switch to time

- **GIVEN** the selector is on Tokens
- **WHEN** the user selects Time
- **THEN** the rows are ordered by run time

### Requirement: Contribution matrix `usage.calls-matrix`

The system SHALL compare each displayed ordinary tool's calls, run time and estimated result tokens
against whole-tree totals.

#### Scenario: Bounded tool rows

- **GIVEN** some tools are not listed in the matrix
- **WHEN** the displayed contributions are compared
- **THEN** the matrix identifies omitted tools and does not treat the displayed rows as the
  whole-tree total

### Requirement: Matrix selection `usage.calls-matrix-select`

When the user selects a matrix value, the system SHALL set the measure and tool scope to that value.

#### Scenario: Select a tool contribution

- **GIVEN** the matrix compares ordinary tool contributions
- **WHEN** the user selects a tool's result-token value
- **THEN** the tool's Grouped calls view opens with Tokens selected

### Requirement: Scoped call views `usage.calls-scoped-views`

The system SHALL offer Grouped calls and Ranked calls views that retain the selected measure and
tool or group when switching views.

#### Scenario: Keep scope when switching views

- **GIVEN** Grouped calls is scoped to a tool and measure
- **WHEN** the user switches to Ranked calls and back
- **THEN** the same tool and measure remain selected

### Requirement: Breakdown levels `usage.calls-levels`

The system SHALL show tools first, a tool's groups when the tool is opened, and a group's three worst calls when the group is opened.

#### Scenario: Worst calls heading

- **GIVEN** a group is opened under the Calls metric
- **WHEN** its worst calls are shown
- **THEN** they are headed "Latest 3"

#### Scenario: Worst calls under time and tokens

- **GIVEN** a group is opened under the Time metric, and then under the Est. tokens metric
- **WHEN** its worst calls are shown
- **THEN** they are headed "Slowest 3" and then "Largest 3"

### Requirement: Ranked call list `usage.calls-ranked-list`

The system SHALL offer "See all" on a tool or group, and "Ranked calls →" on the breakdown, to open a ranked list filtered by tool and group.

#### Scenario: See all for a group

- **GIVEN** a group is opened
- **WHEN** the user selects "See all"
- **THEN** the ranked list opens filtered to that group

#### Scenario: Sort order

- **GIVEN** the ranked list is open
- **WHEN** the user selects Slowest
- **THEN** calls are ordered by run time, longest first

### Requirement: Call rows `usage.calls-row`

The system SHALL show each call as its command without set-up, with its run time, result size, time, agent and a flag.

#### Scenario: Timed-out call

- **GIVEN** a call that timed out
- **WHEN** its row is shown
- **THEN** the row carries the flag "timed out"

#### Scenario: Failed call

- **GIVEN** a call that exited with status 2
- **WHEN** its row is shown
- **THEN** the row carries the flag "exit 2"

### Requirement: Call row details `usage.calls-row-expand`

When a call row is opened, the system SHALL show the full command and how the call ran.

#### Scenario: Full command

- **GIVEN** a call row is opened
- **WHEN** it expands
- **THEN** the full command and its run time and result size are shown

### Requirement: Estimated result tokens `usage.calls-token-estimate`

The system SHALL estimate each call's result tokens as the tokens per character of the call's
session provider per result character, plus 64. The ratio is the same one `context` and `drivers`
use: 0.25 for OpenAI models, 0.41 for Anthropic and other providers (`token-ratio.ts`).

#### Scenario: Estimate

- **GIVEN** a call with a 1,000-character result in an Anthropic session
- **WHEN** its tokens are shown
- **THEN** it reads about 474 tokens

#### Scenario: Estimate on another provider

- **GIVEN** a call with a 1,000-character result in an OpenAI session
- **WHEN** its tokens are shown
- **THEN** it reads about 314 tokens

### Requirement: Estimate marker `usage.calls-estimate-marker`

The system SHALL show every estimated token figure with a leading `~`.

#### Scenario: Estimate with a marker

- **GIVEN** a call with a 1,000-character result
- **WHEN** its tokens are shown
- **THEN** it has a leading `~`

#### Scenario: Estimate is not exact

- **GIVEN** any call's estimated tokens
- **WHEN** the figure is shown
- **THEN** it is presented as an estimate, never as an exact count

### Requirement: Subagent section `usage.calls-subagent-section`

The system SHALL list subagent dispatches in their own Subagents section, grouped by agent type,
and keep dispatches out of ordinary tool contributions and unfiltered rankings.

#### Scenario: Subagent in ranking

- **GIVEN** a session with a subagent dispatch and a shell call
- **WHEN** the tool rankings are shown
- **THEN** the subagent dispatch does not appear in them

#### Scenario: Subagent in ranked list

- **GIVEN** the ranked list is open with no filter
- **WHEN** it is shown
- **THEN** subagent dispatches are not listed

#### Scenario: Child ordinary tool calls

- **GIVEN** a child session used a tool
- **WHEN** the root session's contribution matrix is shown
- **THEN** the child's tool call contributes to that tool's calls, run time and estimated result
  tokens

### Requirement: Subagent figures `usage.calls-subagent-figures`

The system SHALL show a subagent's run time as its wall time from dispatch to its last message,
shown hatched, and its tokens and cost as the child session's exact usage, separately from
estimated tool-result tokens.

#### Scenario: Wall time note

- **GIVEN** the Subagents section is shown
- **WHEN** its footer is read
- **THEN** it states that the time is wall time that runs alongside other work

### Requirement: Shell reader hint `usage.calls-reader-hint`

The system SHALL show a note under the breakdown when at least 10 shell calls are file reads, searches or listings (`cat`, `sed`, `grep`, `rg`, `ls`, `head`, `tail`, `find`, `fd`, `egrep`) and those are at least 10% of all shell calls.

#### Scenario: Hint shown

- **GIVEN** 12 `cat` and `grep` shell calls out of 50 shell calls
- **WHEN** the breakdown is shown
- **THEN** the note reads "12 of 50 shell calls were" followed by the commands, and that the read, grep and glob tools do that without a shell

#### Scenario: Too few reads

- **GIVEN** 10 `cat` calls among 200 shell calls
- **WHEN** the breakdown is shown
- **THEN** no note is shown

#### Scenario: Fewer than ten

- **GIVEN** 8 `cat` calls among 9 shell calls
- **WHEN** the breakdown is shown
- **THEN** no note is shown

### Requirement: Tool calls loading placeholder `usage.calls-loading`

The system SHALL show a placeholder for tool calls only when loading takes longer than 150 milliseconds, and keep it for at least 400 milliseconds.

#### Scenario: Fast load

- **GIVEN** tool calls load in 100 milliseconds
- **WHEN** the tab is shown
- **THEN** no placeholder is shown

### Requirement: Tool calls load failure `usage.calls-load-failure`

If loading the tool calls fails, then the system SHALL show "Couldn't load tool calls" with a Retry action beside the plain per-tool counts.

#### Scenario: Load fails

- **GIVEN** loading the tool calls fails
- **WHEN** the tab is shown
- **THEN** "Couldn't load tool calls" with Retry appears above the per-tool counts

### Requirement: Breakdown loaded on demand `usage.calls-load-breakdown`

The system SHALL load only per-tool and per-group totals when the Tool calls tab opens, and a group's three worst calls when its row opens.

#### Scenario: Opening a group

- **GIVEN** the Tool calls tab shows the breakdown
- **WHEN** the user opens a group
- **THEN** that group's worst three calls are requested and shown

### Requirement: Ranked list loaded in pages `usage.calls-load-ranked`

The system SHALL load the ranked list one page of 10 at a time, with the ranking, filtering and paging done by the server.

#### Scenario: Ranked list

- **GIVEN** the ranked list is open
- **WHEN** the user chooses "Show 10 more"
- **THEN** the next page of 10 calls is requested and appended

### Requirement: Failed call filter `usage.calls-failed-only`

While Ranked calls is open, the system SHALL offer Failed only to show calls that errored or timed
out and keep the displayed matching count, run time and estimated result tokens accurate across
pages.

#### Scenario: Filter failures beyond the first page

- **GIVEN** the first unfiltered page contains no failed calls but later pages contain an error and
  a timeout
- **WHEN** the user selects Failed only
- **THEN** both failed calls appear in the filtered total and the page list
