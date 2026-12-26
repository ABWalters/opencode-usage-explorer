# Cache Health and the CLI Store Specification

## Purpose

Cache health shows where a session lost its prompt cache, how many tokens were
sent again, and why. The CLI (`usage-explorer cache` and `usage-explorer sync`)
answers this over any period, from a disposable store that the CLI keeps under
`$XDG_CACHE_HOME/usage-explorer/`. The plugin does not keep a store: its reads
stay live and capped at 30 days, as recorded in the decision
[the CLI keeps a disposable store](../decisions/2026-12-26-cli-disposable-store.md).

Agents use the commands only. The store's tables are private and may change at
any time. There is no SQL interface and no documented view. The store keeps each
session's project path, which `sessions`, `session` and `usage --by project` show;
it keeps no session titles, prompts or tool text.

## Requirements

### Requirement: Rule as a pure function `cache.rule-pure`

The cache-miss rule SHALL be a pure function over one session's requests in
sequence order, shared by the CLI store. Its version is `rulesVersion`.

#### Scenario: First request of a session

- **GIVEN** a session with one counted request
- **WHEN** the rule judges it
- **THEN** the request is not judged, is not a miss, and has the trigger
  `first-request`. It still counts in the hit rate.

### Requirement: Miss thresholds `cache.rule-miss-thresholds`

A request SHALL be a miss only when its comparable prompt is at least 10,000
tokens, its re-sent tokens are at least 10,000, and its re-sent tokens are at
least half of the comparable prompt.

Definitions:

- **Prompt** = input + cache read + cache write.
- **Comparable prompt** = the smaller of this request's prompt and the previous
  counted request's prompt in the same session.
- **Idle gap** = previous request start → this request start.

#### Scenario: Below a floor

- **GIVEN** a comparable prompt of 9,000 tokens, all re-sent
- **WHEN** the rule judges it
- **THEN** it is not a miss

#### Scenario: Under half re-sent

- **GIVEN** a comparable prompt of 30,000 tokens with 12,000 re-sent (40%)
- **WHEN** the rule judges it
- **THEN** it is not a miss

### Requirement: Re-sent tokens `cache.rule-resent`

Re-sent tokens SHALL be the comparable prompt minus this request's cache read,
never below zero. Re-sent totals in reports SHALL sum over misses only.

#### Scenario: Cache read above the comparable prompt

- **GIVEN** a cache read larger than the comparable prompt
- **WHEN** the rule judges it
- **THEN** the re-sent tokens are zero

### Requirement: Prompt-changed reason `cache.rule-reason-prompt-changed`

A miss SHALL have the reason `prompt-changed` when a compaction, a model switch
notice, or a change of model or variant lies between the two requests, or when
an instruction notice lies between them and the gap is not idle.

#### Scenario: Compaction between requests

- **GIVEN** a compaction message between two requests
- **WHEN** the second request is a miss
- **THEN** its reason is `prompt-changed` and its trigger is `compaction`

#### Scenario: Model or variant change

- **GIVEN** the second request uses another model or variant
- **WHEN** the second request is a miss
- **THEN** its reason is `prompt-changed` and its trigger is `model-change`

### Requirement: Idle reason `cache.rule-reason-idle`

A miss SHALL have the reason `idle` when the idle gap is longer than five
minutes and no prompt-changed event explains it. A gap of exactly five minutes
is not idle.

#### Scenario: Gap just over five minutes

- **GIVEN** a gap of five minutes and one millisecond
- **WHEN** the second request is a miss
- **THEN** its reason is `idle`

### Requirement: Unexplained reason `cache.rule-reason-unexplained`

A miss with no explaining event and a short gap SHALL have the reason
`unexplained`. Reasons are evidence from the order of events, not proof.

### Requirement: Reason order `cache.rule-reason-order`

Reasons SHALL be assigned in this order, and the first match wins: prompt-changed
for a compaction, a model change or a model switch; then idle; then
prompt-changed for an instruction notice; then unexplained.

#### Scenario: Compaction during an idle gap

- **GIVEN** a compaction between two requests more than five minutes apart
- **WHEN** the second request is a miss
- **THEN** its reason is `prompt-changed`

### Requirement: Trigger order `cache.rule-trigger-order`

Every judged request SHALL carry one trigger, the first of these that matches:
`compaction`; `model-change`; `instructions-changed`; `subagent-finished` (a
subagent's result arrived); `background-finished` (a shell result arrived);
`user-message` or `message-to-subagent` (a user message, in a root or a subagent
session); `tool-loop` (the previous request ended with tool calls); otherwise
`other`. The first request of a session has `first-request`.

### Requirement: No-prompt requests `cache.rule-no-prompt`

A request with no input, cache read or cache write tokens SHALL get the trigger
`no-prompt`, SHALL NOT be a miss, and SHALL NOT be compared with the next request.
Notices before it still explain the next judged request. Without this rule an
empty request would hide the miss that follows it.

### Requirement: Trigger for user messages `cache.rule-trigger-user`

A user message SHALL give `user-message` in a root session and
`message-to-subagent` in a subagent session.

### Requirement: Tool-loop trigger `cache.rule-trigger-tool-loop`

When the previous request finished with tool calls and no earlier trigger
matches, the trigger SHALL be `tool-loop`.

### Requirement: Events between requests `cache.rule-events-between`

Only the notices between the previous counted request and this one SHALL
explain this request. A notice before the previous request, or after this one,
SHALL NOT count.

### Requirement: Store build `cache.store-build`

The store SHALL hold, for every session of the source, one row per assistant
message (with its counting flags and any judgment), and one row per notice that
can explain a request. It SHALL build the whole history in one write transaction.

### Requirement: Changed sessions are read again `cache.store-refresh-changed`

A session SHALL be read again in full when any of these changes: its message
count, its highest sequence number, its latest message update time, its part
count, its latest part update time, its parent, its fork flag or its creation
time. Otherwise it SHALL NOT be read.

#### Scenario: A running message finishes

- **GIVEN** a message whose update time changes
- **WHEN** the store refreshes
- **THEN** that session, and only that session, is read again

### Requirement: Removed sessions `cache.store-refresh-removed`

A session that the source no longer has SHALL be removed from the store with its
requests and notices. Deleted history is gone from the store; a rebuild does not
restore it.

### Requirement: Fork copies `cache.store-fork-copies`

Copied messages of a fork (dated before the fork session started) SHALL be
stored with `counted = 0`, SHALL NOT be usable, and SHALL NOT be judged.

### Requirement: Negative tokens `cache.store-tokens`

A negative token count SHALL be stored as zero, as the usage reads count it.

### Requirement: Versions `cache.store-versions`

The store SHALL record a layout version and the rules version. A store built
with another layout version, another rules version or another source path SHALL
be dropped and rebuilt before use.

### Requirement: Rebuild on request `cache.store-rebuild`

`sync --rebuild` SHALL drop the store and load every session again. It fixes
edits that change no update time, which an incremental refresh cannot see.

### Requirement: Damaged store `cache.store-damaged`

A store file that SQLite cannot read SHALL be removed and rebuilt once, because
the store is disposable. A damaged source SHALL NOT be treated the same way.

### Requirement: Store privacy `cache.store-privacy-files`

The store folder SHALL be readable only by the user (mode 0700), and each store
file, including its WAL and shared-memory files, SHALL be readable only by the
user (mode 0600). The store SHALL hold IDs, times, token counts, cost, model,
agent, the notice kind, flags and judgments. It SHALL NOT hold prompts,
replies, tool input or output, command text or session titles. Titles are read
live from OpenCode when a command prints them.

### Requirement: Unsupported source `cache.store-source-unsupported`

When OpenCode's schema is not supported, a refresh SHALL fail with the usual
unsupported-schema message, and SHALL NOT create or change the store. Commands
with `--no-sync` still read the last good store.

### Requirement: Concurrent writers `cache.store-concurrent`

Only one refresh SHALL write at a time. A second process SHALL wait for the
write lock for up to 60 seconds. Readers SHALL see the last committed state. Two
processes syncing at once SHALL both finish and leave one consistent store.

### Requirement: Store matches the usage read `cache.store-parity-usage`

For any window, the store's tokens and recorded cost per model SHALL equal the
plugin's live usage read for the same window.

### Requirement: Store matches a fresh build `cache.store-parity-cache`

For any window, the store's cache figures SHALL equal those of a store built
from scratch from the same source, before and after an incremental change.

### Requirement: Sync refreshes first `cache.sync-refresh`

`cache` and `sync` SHALL refresh the store before they answer, unless the command
has `--no-sync`. `--no-sync` SHALL read the store as it is, and SHALL fail with a
message to run `sync` when the store is missing or not current.

### Requirement: Sync check `cache.sync-check`

`sync --check` SHALL refresh the store, then compare it with two live reads of
the last 30 days: OpenCode's usage read (the plugin's own path) for usage, and a
store built from scratch in memory for cache figures. Any difference SHALL be
listed and the command SHALL exit 1. Recorded cost may differ by one millionth
of a dollar, or one millionth of the amount when that is larger, because a float
sum may round differently. Tokens must match exactly. The compared window ends two minutes before now, so
requests still streaming are left out. A difference SHALL first trigger one more
refresh and comparison; only a difference that remains is reported.

A source database that SQLite cannot read SHALL NOT delete the store. The store is
removed only when SQLite's own check finds the store file itself damaged.

### Requirement: Hit rate `cache.report-hit-rate`

The hit rate SHALL be cache read ÷ (input + cache read + cache write).

### Requirement: No cache data `cache.report-no-cache-data`

A group with no cache read and no cache write SHALL show no hit rate, not 0%.
A group that only wrote cache has a real 0%.

### Requirement: Reason totals `cache.report-reasons`

Misses and re-sent tokens SHALL be split by reason: prompt-changed, idle and
unexplained. Their sums SHALL equal the totals of the group.

### Requirement: Group order `cache.report-order`

Groups SHALL be sorted by re-sent tokens, then by key, in descending and
ascending order respectively.

### Requirement: Row limit `cache.report-limit`

Groups past the row limit SHALL be cut, and the cut SHALL be reported as
`truncated` in JSON and as a note in text.

### Requirement: Arguments `cache.cli-arguments`

`cache` SHALL accept `--by model|agent|session|trigger` (default model), one
period (`--last Nd` of any length, default `7d`; `--this-week`; `--from` and
`--to`; or `--all`), `--tz`, `--database`, `--json`, `--no-sync` and
`--limit N` (default 50, from 1 to 10,000). `sync` SHALL accept `--check` or
`--rebuild` (not both), and `--database`. Unknown flags and repeated flags SHALL
be usage errors.

### Requirement: Exit codes `cache.cli-exit-codes`

Both commands SHALL exit 0 when they complete, 1 for a data or store failure
(a missing database, an unsupported schema, a missing store with `--no-sync`, or
a failed `--check`), and 2 for invalid arguments. A failure SHALL write one
concise message to standard error, and no partial report to standard output.

### Requirement: JSON report `cache.cli-json`

With `--json`, `cache` SHALL write one object with `schemaVersion` (1),
`rulesVersion`, `syncedAt` (ISO time, or null), `groupBy`, `period` (`from`,
`to`, `timeZone`, `kind`), `rule` (the thresholds and definitions), `totals`,
`groups`, `warnings` and `truncated`. Each group and the totals carry `requests`,
`promptTokens`, `cacheReadTokens`, `hitRate`, `misses`, `resentTokens` and
`reasons`.

### Requirement: Long periods `cache.cli-period-any-length`

`cache` SHALL accept any whole number of days. The 30-day limit applies to the
plugin and the dashboard only; the CLI's store answers any period, as the
`usage` command does (see `usage.cli-any-range`).

### Requirement: All history `cache.cli-period-all`

`--all` SHALL start at the first request the store holds, so the printed dates
are real. `kind` SHALL be `all`.

### Requirement: Session titles `cache.cli-session-titles`

With `--by session`, each row SHALL show its session title, read live from
OpenCode for the rows printed. A missing title shows the session ID.

### Requirement: Text report `cache.cli-text`

Text output SHALL name the grouping, the period, the time zone and the sync time,
then the totals, the misses by reason, and one tab-separated row per group. A
group that holds a `claude-agent` request SHALL be marked approximate, whatever the
grouping, and the
report SHALL note that its rows can add up several API calls.

### Requirement: Store-only answers `cache.cli-no-sync`

With `--no-sync`, `cache` SHALL answer from the store as it is, without writing
to it.

### Requirement: No cache data in CLI output `cache.cli-no-cache-data`

When a model has no cache data, JSON SHALL give `hitRate: null`, and text SHALL
show `no cache data`.

## Out of scope in phase 1

- Tool calls in the store, `tools`, `compare`, and list prices. These are later
  phases of the plan. (`usage`, `sessions` and `session` on the store are phase 2,
  described in `standalone.md`.)
- SQL and schema commands, and any documented view. The store is private.
- Any change to the plugin: its reads stay live, capped at 30 days, with no
  store and no panel change.
- Other agents. Only OpenCode is read.
