# Token Usage Data Specification

## Purpose

How the Token usage GUI gets its data from a machine: the data calls, the limits on what a response holds, and the incremental indexing of a long history.

## Requirements

### Requirement: Data calls `usage.data-rpc`

The system SHALL expose usage to the GUI through the RPC `token-usage.data` with the methods `info`, `totals`, `capacity`, `sessions`, `session`, `sessionDay`, `toolCalls` and `toolCallList`.

#### Scenario: Legacy machine rejects the clock

- **GIVEN** a machine whose plugin rejects the `now` field of `totals`
- **WHEN** Totals is requested from it
- **THEN** the request is retried with `tz` only and the Totals view still loads

#### Scenario: Machine without identity request

- **GIVEN** a machine whose plugin does not implement `info`
- **WHEN** machines are listed
- **THEN** it is shown online under its configured name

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

### Requirement: Usage index `usage.history-index`

The system SHALL answer `totals` and `sessions` from a persistent usage index.

#### Scenario: Warm usage index

- **GIVEN** the index covers the lookback
- **WHEN** Totals is requested
- **THEN** the answer does not scan older messages

#### Scenario: History changed

- **GIVEN** messages in the indexed period were deleted or imported
- **WHEN** the next request is answered
- **THEN** the index is rebuilt

### Requirement: Indexing older history `usage.history-backfill`

When history older than 48 hours is not yet indexed, the system SHALL index it once, newest first and a slice per request that takes about 250 milliseconds.

#### Scenario: First request on a large history

- **GIVEN** a database with a year of usage and no usage index yet
- **WHEN** Totals is requested
- **THEN** the newest days are answered at once, and later requests add older days

### Requirement: Incomplete responses `usage.history-incomplete`

While the whole range is not indexed, the system SHALL mark a response `complete: false`.

#### Scenario: Range being indexed

- **GIVEN** a database with a year of usage and no usage index yet
- **WHEN** Totals is requested
- **THEN** the response has `complete: false` until later requests have indexed the whole range, after which `complete` is true

### Requirement: Recent hours read live `usage.history-recent`

The system SHALL read the last 48 hours from the database on every request, by the server's clock, not the viewer's.

#### Scenario: Recent messages

- **GIVEN** messages were recorded within the last 48 hours
- **WHEN** Totals is requested
- **THEN** they are read from the database, with the last 48 hours measured by the server's clock

### Requirement: Shared usage index `usage.history-shared`

The system SHALL let two processes share the index file without corrupting it.

#### Scenario: Two processes

- **GIVEN** two processes use the same index file
- **WHEN** both read and write it
- **THEN** the index is not corrupted

### Requirement: Asking again `usage.history-repoll`

While a response is incomplete, the GUI SHALL show what it has and ask again after at least 600 milliseconds, and after twice as long as the last answer took (at most 10 seconds), starting the count over when the range changes.

#### Scenario: Incomplete response

- **GIVEN** Totals received a response with `complete: false`
- **WHEN** the GUI has shown what it has
- **THEN** it asks again after the waiting time, until the response is complete
