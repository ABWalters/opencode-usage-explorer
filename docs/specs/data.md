# Token Usage Data Specification

## Purpose

How the Token usage GUI gets its data from a machine: the data calls, the limits on what a response holds, how history is read and cached, what the panel shows when the database does not match, and what counts as usage.

## Requirements

### Requirement: Data calls `usage.data-rpc`

The system SHALL expose usage to the GUI through the RPC `token-usage.data` with the methods `info`, `totals`, `capacity`, `sessions`, `session`, `sessionDay`, `toolCalls` and `toolCallList`.

#### Scenario: Totals request

- **GIVEN** a machine running the plugin
- **WHEN** the Totals view requests data
- **THEN** the `totals` method answers with the usage for the chosen period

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

The system SHALL read the current UTC day and the two days before it from the database on every request, and SHALL run all database reads in a background Worker, so that a read does not block the OpenCode server.

#### Scenario: Slow read on a large history

- **GIVEN** a read of the whole history takes several seconds
- **WHEN** Totals is requested
- **THEN** the OpenCode server keeps answering other requests while the read runs

### Requirement: Closed-day cache `usage.history-closed-cache`

The system SHALL cache each finished UTC day that is older than the live window in one JSON file per day. It SHALL use a cached day only when the day's check value (message count and the sum of message times) matches a fresh read of the database.

#### Scenario: Cached day reused

- **GIVEN** a finished day is cached and its check value matches the database
- **WHEN** Totals is requested
- **THEN** that day is answered from the cache and its messages are not read again

#### Scenario: Changed day read again

- **GIVEN** a cached day's check value differs from the database
- **WHEN** that day is needed
- **THEN** the day is read again and its file is replaced

#### Scenario: Live days never cached

- **GIVEN** a day is in the live window
- **WHEN** its usage is read
- **THEN** no cache file is written for it

#### Scenario: Damaged cache file

- **GIVEN** a cache file is unreadable or malformed
- **WHEN** its day is needed
- **THEN** the file counts as missing and the day is read again

#### Scenario: Two processes write one day

- **GIVEN** two OpenCode servers on one database write the same day
- **WHEN** both finish
- **THEN** the file is whole, because each write is a temporary file renamed into place

#### Scenario: Cache turned off

- **GIVEN** the `cache` option is `false`
- **WHEN** Totals is requested
- **THEN** every day is read from the database and no cache file is written

### Requirement: Warming answer `usage.history-warming`

While older days are not yet cached, the system SHALL fill them newest first in the background. If the days a request needs are not ready within about 15 seconds, the system SHALL answer with a `warming` error that gives the days done and the total. The GUI SHALL NOT ask again by itself; Retry and the regular refresh ask again.

#### Scenario: First open on a large history

- **GIVEN** a database with a year of usage and an empty cache
- **WHEN** Totals is requested and its days are not ready within about 15 seconds
- **THEN** the answer is a `warming` error with the days done out of the total, and filling continues

#### Scenario: Retry after filling

- **GIVEN** the `warming` error was shown and filling has finished
- **WHEN** the user presses Retry
- **THEN** the full answer is shown

### Requirement: Recent hours read live `usage.history-recent`

The system SHALL read the last 48 hours from the database on every request, by the server's clock, not the viewer's.

#### Scenario: Recent messages

- **GIVEN** messages were recorded within the last 48 hours
- **WHEN** Totals is requested
- **THEN** they are read from the database, with the last 48 hours measured by the server's clock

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

The system SHALL count each assistant and compaction message once. It SHALL skip the copies that a fork writes into its session, which are messages dated before the session's own start. It SHALL count a negative token field as zero.

#### Scenario: Fork copies skipped

- **GIVEN** a forked session holds copies of messages dated before the session started
- **WHEN** usage is totalled
- **THEN** those copies add nothing

#### Scenario: Negative token field

- **GIVEN** a message with 100 input tokens and -50 cache read tokens
- **WHEN** its tokens are totalled
- **THEN** the total is 100

#### Scenario: Compaction counted

- **GIVEN** a compaction message with recorded usage
- **WHEN** usage is totalled
- **THEN** its usage is counted
