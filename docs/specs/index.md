# Token Usage Specification

## Purpose

Token usage shows the user's real OpenCode token and cost usage over time, per model and per session, and how much of their Claude and Codex subscription limits is left. It is read in OpenCode Desktop's side panel. This file holds the panel's entry points, usage source and definitions, header and view state. Related specs: `standalone.md` (CLI reports and the local dashboard), `cache.md` (CLI cache health and the disposable store), `context.md` (CLI starting-context report), `compare.md` (CLI period comparison with `--vs`), `drivers.md` (CLI usage drivers), `events.md` (CLI event rows, one JSON object per line), `time-picker.md` (shared period and custom range selection), `machines.md` (machine selection and timeouts), `data.md` (data contract and the 30-day window), `loading.md` (loading, reloads, refresh and failures), `totals.md` (period display, stepping and chart), `group-by.md` (group by model and session, day selection, cross-filter, share strips, narrow layout), `share-layout.md` (share strips and session-map layout), `session-detail.md` (session detail, cost drivers, timeline), `plan-limits.md` and `plan-limits-reading.md` (plan limits ring and how limits are read), and `tool-calls.md` and `tool-calls-grouping.md` (tool calls and how they are grouped).

## Requirements

### Requirement: Panel entry points `usage.entry-points`

The system SHALL offer the Token usage panel through a side-panel tab, a launcher row on the session's New tab page and + menu, the palette command "Open token usage", and the shortcut `ctrl+cmd+U` on macOS or `ctrl+alt+U` elsewhere.

#### Scenario: Open with a session

- **GIVEN** a session is open
- **WHEN** the user runs the shortcut or the palette command
- **THEN** the Token usage tab opens or closes in the side panel

### Requirement: No session open `usage.entry-no-session`

If no session is open, then the system SHALL show the message "Open a session to show token usage" and open nothing when the user runs the shortcut or the palette command.

#### Scenario: Open without a session

- **GIVEN** no session is open
- **WHEN** the user runs the shortcut or the palette command
- **THEN** the message "Open a session to show token usage" is shown and nothing opens

### Requirement: Launcher row hidden `usage.entry-launcher-hidden`

While no session is open, the system SHALL NOT list a Token usage launcher row on the New tab page or in the + menu.

#### Scenario: Launcher row hidden without a session

- **GIVEN** no session is open
- **WHEN** the user opens the New tab page or the + menu
- **THEN** no Token usage launcher row is listed

### Requirement: Read-only usage source `usage.source-readonly`

The system SHALL read usage from OpenCode's database read-only, from the database file OpenCode itself uses, or from the path in the `database` option when that is set.

#### Scenario: Database missing

- **GIVEN** the database file does not exist
- **WHEN** the view requests data
- **THEN** the request fails and the panel shows the failure with a Refresh action

#### Scenario: Each request reads fresh data

- **GIVEN** new messages were recorded after the last request
- **WHEN** the view next requests data
- **THEN** the new messages are counted

### Requirement: Plugin options `usage.config-options`

The system SHALL accept one option from the plugin's entry in the OpenCode config, and no other option and no environment variable of its own. `database` is the path of the OpenCode database to read; when it is not set, the system SHALL use the file OpenCode itself uses.

#### Scenario: No options

- **GIVEN** the plugin entry has no options
- **WHEN** the view requests data
- **THEN** OpenCode's own database is read

### Requirement: Invalid options `usage.config-invalid`

The system SHALL check the options once, at startup. For an unknown option or a value of the wrong kind, it SHALL keep running, answer every data call with one `invalid-config` error that names the option and the kind of value expected, and show that one message in place of the views, as for an unsupported schema. It SHALL NOT fall back to a default for a bad value.

#### Scenario: Wrong kind of value

- **GIVEN** the option `database` is the number 5
- **WHEN** a data view is opened
- **THEN** the panel shows one message that names the option `database` and says it expects a file path

### Requirement: Database file missing `usage.database-missing`

The system SHALL answer every data call, when the database file it would read does not exist, with one `database-missing` error whose message is `No OpenCode database at <path>. Set the \`database\` option or start OpenCode once.`It SHALL NOT pass on a raw SQLite error. It SHALL keep answering`info`.

#### Scenario: Database file not there

- **GIVEN** the database file at the resolved path does not exist
- **WHEN** a data view is opened
- **THEN** the panel shows that one message with the path, and no SQLite error text

### Requirement: Usage counted from assistant messages `usage.counts-assistant`

The system SHALL count usage from assistant messages only.

#### Scenario: Message types

- **GIVEN** a session with user messages and assistant messages
- **WHEN** usage is totalled
- **THEN** only the assistant messages contribute

### Requirement: Token definition `usage.token-definition`

The system SHALL define a token total as input + output + reasoning + cache read + cache write.

#### Scenario: Summing a message

- **GIVEN** a message with 100 input, 50 output, 10 reasoning, 200 cache read and 30 cache write tokens
- **WHEN** its tokens are totalled
- **THEN** the total is 390

### Requirement: Cost definition `usage.cost-definition`

The system SHALL show recorded cost as the cost OpenCode recorded for each message. The daily chart,
By agent and Session Breakdown SHALL show recorded cost only. Only the Model Cost column, and the
hero, rank and share that follow it in the Model view, MAY add verified API-equivalent estimates
from [`usage.subscription-api-estimate`](totals.md), and only when that estimate is enabled. Any
amount that includes an estimate SHALL carry an asterisk and a disclosure that it is not a charge.

#### Scenario: Recorded cost of zero

- **GIVEN** messages recorded with a cost of zero
- **WHEN** cost is shown
- **THEN** those messages add $0 to the recorded cost totals

#### Scenario: Recorded-only views

- **GIVEN** API estimates are enabled
- **WHEN** the daily chart, By agent or Session Breakdown is shown
- **THEN** every cost shown is recorded cost, and no estimate is added to it

#### Scenario: Model Cost with an estimate

- **GIVEN** API estimates are enabled and a model has at least one priced message
- **WHEN** the Model Cost column is shown
- **THEN** its amount is recorded cost plus that model's estimate, marked with an asterisk and a
  disclosure that the estimate is not a charge

#### Scenario: Model Cost without an estimate

- **GIVEN** API estimates are disabled, pending, unavailable, or a model has no priced message
- **WHEN** the Model Cost column is shown
- **THEN** its amount is recorded cost, with no asterisk

### Requirement: Header order `usage.header-order`

The system SHALL show the Group by control (Model or Session) at the left of the header, the machine selector after it when more than one machine is listed, and the plan limits ring at the right edge.

#### Scenario: Header with one machine

- **GIVEN** one machine is listed
- **WHEN** the header is shown
- **THEN** Group by is at the left and the plan limits ring at the right, with no machine selector between them

#### Scenario: Two machines

- **GIVEN** two machines are listed
- **WHEN** the header is shown
- **THEN** the machine selector sits after Group by, and the plan limits ring stays at the right edge

### Requirement: Header on a narrow panel `usage.header-narrow`

When the panel is 420 px wide, the system SHALL keep the Group by control, the machine selector and the plan limits ring on one row.

#### Scenario: Narrow panel

- **GIVEN** the panel is 420 px wide with two machines
- **WHEN** the header is shown
- **THEN** Group by, the machine selector and the ring all stay on one row

### Requirement: Theme `usage.theme-follow`

The system SHALL follow the host's light and dark theme without a reload.

#### Scenario: Theme change

- **GIVEN** the panel is open
- **WHEN** the host switches between light and dark
- **THEN** the panel recolours without a reload

### Requirement: Single scroll area `usage.scroll-one-area`

The system SHALL scroll the whole panel in one scroll area, including the session list and detail.

#### Scenario: Scrolling the session list

- **GIVEN** the session list and a session detail are taller than the panel
- **WHEN** the user scrolls
- **THEN** the whole panel scrolls in one scroll area

### Requirement: View state not kept `usage.view-state-reset`

The system SHALL reset the period, unit, group-by and focus to their defaults each time the panel mounts.

#### Scenario: Reopen

- **GIVEN** the user changed the unit to cost and grouped by Session
- **WHEN** the panel is reopened
- **THEN** it shows tokens grouped by Model on the rolling 7-day period
