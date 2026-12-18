# Token Usage Data Specification

## Purpose

How the Token usage GUI gets its data from a machine: the data calls, the limits on what a response holds, how reads are limited to 30 days, what the panel shows when the database does not match, and what counts as usage.

## Requirements

### Requirement: Data calls `usage.data-rpc`

The system SHALL expose usage to the GUI through the RPC `token-usage.data` with the methods `info`, `totals`, `capacity`, `sessions`, `session`, `sessionDay`, `toolCalls` and `toolCallList`.

#### Scenario: Totals request

- **GIVEN** a machine running the plugin
- **WHEN** the Totals view requests data
- **THEN** the `totals` method answers with the usage for the chosen period, grouped by model, agent and time bucket

### Requirement: No row-level data `usage.data-no-rows`

The system SHALL NOT send message-level or call-level rows in a response, except one page of at most 50 calls.

#### Scenario: Session detail request

- **GIVEN** a session with many messages
- **WHEN** its detail is requested
- **THEN** no message-level rows are sent

### Requirement: Bounded responses `usage.data-bounded-lists`

The system SHALL bound every list in a response: past 200 models in Totals or in a session the smallest are folded into one "other" model, and past 6000 Totals rows the oldest buckets are dropped.

#### Scenario: More models than the limit

- **GIVEN** the history uses 230 models
- **WHEN** Totals is requested
- **THEN** the 199 largest are listed, then "other" with the rest, and the totals are unchanged

### Requirement: Live reads `usage.history-live-read`

The system SHALL read every answer from the database on each request, keep no cache of usage on the server, and run all database reads in a background Worker, so that a read does not block the OpenCode server.

#### Scenario: Slow read

- **GIVEN** a read takes several seconds
- **WHEN** Totals is requested
- **THEN** the OpenCode server keeps answering other requests while the read runs

#### Scenario: Fresh numbers

- **GIVEN** a message was recorded after the last request
- **WHEN** the same period is requested again
- **THEN** the message is counted

### Requirement: Window of at most 30 days `usage.window-max-30-days`

The system SHALL answer a data call that scans messages (`totals` and `sessions`) only for a time range of at most 30 days, and SHALL reject a larger range with one error that names the limit. A call that reads one session by id (`session`, `sessionDay`, `toolCalls`, `toolCallList`) is limited by the session, not by time.

#### Scenario: Range within the limit

- **GIVEN** a request for exactly 30 days
- **WHEN** Totals or the session list is requested
- **THEN** the usage in that range is answered

#### Scenario: Range over the limit

- **GIVEN** a request for 31 days, or 400 days
- **WHEN** Totals or the session list is requested
- **THEN** the answer is one error that says the range is at most 30 days, and nothing is read

### Requirement: Sessions per day `usage.sessions-days`

The system SHALL give each session in the Sessions list its usage per local day in the viewer's time zone (`tz`), taken from the same grouped read as the session's totals. Days with no usage are left out. A subagent's usage counts on its own day under its root session, and the model filter applies to the days as it does to the totals, so the days add up to the session's tokens and cost in the list. A session has at most 32 days, because a 30-day range can touch 32 local dates when a clock change falls inside it.

#### Scenario: Day on the viewer's clock

- **GIVEN** a message at 03:00 UTC on 10 March
- **WHEN** the list is requested for Los Angeles and for Berlin
- **THEN** the message is on 9 March in Los Angeles and on 10 March in Berlin

#### Scenario: Subagent on another day

- **GIVEN** a root session with usage on 9 March and a subagent with usage on 10 March
- **WHEN** the list is requested
- **THEN** the root's days show both days, and their tokens and cost add up to the root's totals

#### Scenario: Range across a clock change

- **GIVEN** a session with usage on every local date that a 30-day range touches (8 March to 7 April 2026, where Los Angeles springs forward)
- **WHEN** the list is requested for that range in Los Angeles
- **THEN** the session has all 32 days, and the days still add up to its tokens and cost

### Requirement: Session slices `usage.session-slices`

The system SHALL answer a session's summary with its slices: the usage of the whole session tree (the root and its subagents) per model, agent and local day in the viewer's zone, in the Totals shape. The `m` and `a` indexes point into the response's own `models` and `agents`. The slices cover the whole life of the session, not a time range, as the session reads do (see `usage.window-max-30-days`). The slices and the detail are computed by one Worker read under one database snapshot, so they come from the same data and add up to the detail's tokens and cost. Past `SLICES_MAX` rows the oldest days are dropped, as in Totals, so the sum then falls short.

#### Scenario: Slices add up to the detail

- **GIVEN** a session tree with usage in several models and agents
- **WHEN** its summary is requested
- **THEN** the slices' tokens and cost add up to the detail's tokens and cost

#### Scenario: Session longer than 30 days

- **GIVEN** a session with usage 90 days apart
- **WHEN** its summary is requested
- **THEN** every message is in the slices, on its own local day

### Requirement: Periods the GUI offers `usage.window-gui-periods`

The system SHALL offer only periods of at most 30 days, and SHALL ask for exactly the period on screen: the data for a period is requested when it is chosen, stepped to, or refreshed. Every period, rolling or calendar, can be stepped back. The panel SHALL NOT offer an "all" period, a long range, a calendar month or a heatmap of more than 30 days. It SHALL keep the data it fetched in memory only while the panel is open.

#### Scenario: Period menu

- **GIVEN** the period menu is open
- **WHEN** its rows are listed
- **THEN** they are Last 24 hours, Last 7 days, Last 30 days, Today and This week

#### Scenario: Stepping back

- **GIVEN** the period is This week or Last 7 days
- **WHEN** the user steps back
- **THEN** the previous 7 days are requested as one range of at most 7 days

### Requirement: Unsupported schema `usage.schema-unsupported`

When the database lacks a table, column or message field that the plugin reads, the system SHALL answer every data call with one `unsupported-schema` error that names the missing item, and SHALL show one message in place of the views.

#### Scenario: Missing column

- **GIVEN** the database lacks a column the usage query reads
- **WHEN** a data view is opened
- **THEN** the panel shows one message that names the missing item and the tested OpenCode version, and no partial numbers

#### Scenario: New migration only

- **GIVEN** the database has a newer migration, and every table and column the plugin reads is present
- **WHEN** usage is requested
- **THEN** the usage is shown

#### Scenario: Plan limits with an unsupported schema

- **GIVEN** the database lacks a column the usage query reads
- **WHEN** plan limits are read
- **THEN** plan limits are still shown

### Requirement: Usage counting `usage.counting-rules`

The system SHALL count each assistant message once, exactly as OpenCode's own stats do. It SHALL skip the copies that a fork writes into its session, which are messages dated before the session's own start. It SHALL count a negative token field as zero. It SHALL NOT count compaction messages.

#### Scenario: Fork copies skipped

- **GIVEN** a forked session holds copies of messages dated before the session started
- **WHEN** usage is totalled
- **THEN** those copies add nothing, and each original message is counted once

#### Scenario: Negative token field

- **GIVEN** a message with 100 input tokens and -50 cache read tokens
- **WHEN** its tokens are totalled
- **THEN** the total is 100

#### Scenario: Compaction not counted

- **GIVEN** a compaction message with recorded usage
- **WHEN** usage is totalled
- **THEN** its usage is not counted
