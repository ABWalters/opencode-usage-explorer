# Standalone Usage Specification

## Purpose

The standalone command-line report and local dashboard for one OpenCode
database. They use the existing usage definitions but do not require OpenCode
Desktop. They do not provide plan limits, multiple-machine selection, or
bridge/fleet behavior.

## Requirements

### Requirement: CLI usage command `usage.cli-command`

The path-installed executable SHALL provide `usage-explorer usage --by
model|agent|tree|project|day|week|month`, defaulting to model, the last seven
rolling days, local time, text output and OpenCode's database, and accepting
`--database <path>`, `--tz <iana-zone>`, `--limit <n>` (text only), `--no-sync`,
`--json` and opt-in `--api-pricing`, and `--vs previous|<from>..<to>` to compare
with a second period (see [`compare.md`](compare.md)); it is installed from a checkout. It answers
from the usage store under `$XDG_CACHE_HOME/usage-explorer/`, which it refreshes
from OpenCode's database first unless `--no-sync` is given. The store needs that
cache folder to be writable when it refreshes the store; `--no-sync` reads without
writing. If the folder cannot be written, the command exits 1 and names the folder. The store also needs OpenCode's project
table and message sequence numbers. `--limit` with `--json` and `--no-sync` with
`--api-pricing` are argument errors (exit 2). A period that starts before 1970
is an argument error (exit 2).

#### Scenario: Defaults

- **GIVEN** the user runs `usage-explorer usage` without options
- **WHEN** the report is produced
- **THEN** it groups by model for the last seven rolling days in the process's
  local time zone, refreshing the store from OpenCode's database first

#### Scenario: Explicit database and JSON

- **GIVEN** the user supplies `--database /path/opencode.db --json`
- **WHEN** the report is produced
- **THEN** the selected local database is read and one versioned JSON report
  is written to standard output

### Requirement: CLI period selection `usage.cli-period`

The command SHALL accept exactly one period form (`--last <duration>`,
`--this-week`, `--all`, or `--from YYYY-MM-DD --to YYYY-MM-DD`), default to
`--last 7d`, and accept positive whole-day rolling durations of any length ending
now. `--all` starts at the first request the store holds. `--this-week` starts at
local Monday midnight and ends now; explicit dates
include both local dates through midnight after `to`, exclusively. `--tz`
selects a valid IANA zone for boundaries and labels; otherwise local time is
used.

#### Scenario: Default rolling interval

- **GIVEN** no period option is supplied
- **WHEN** the CLI resolves the interval
- **THEN** it uses the seven rolling days ending at the current instant

#### Scenario: This week

- **GIVEN** the current local date is Wednesday
- **WHEN** the user selects `--this-week`
- **THEN** the interval begins Monday at local midnight and ends now

#### Scenario: Inclusive explicit dates

- **GIVEN** the user selects `--from 2026-12-01 --to 2026-12-03 --tz Europe/Berlin`
- **WHEN** the interval is queried
- **THEN** it includes all usage on local dates 1, 2 and 3 December and excludes
  usage at or after local midnight on 4 December

#### Scenario: Conflicting or incomplete periods

- **GIVEN** the user combines period forms or supplies only one explicit date
- **WHEN** arguments are validated
- **THEN** the command rejects the invocation with a usage error and does not
  query the database

#### Scenario: Invalid time zone or date

- **GIVEN** a date is malformed, `from` is after `to`, or `--tz` is not a valid
  IANA time zone
- **WHEN** arguments are validated
- **THEN** the command rejects the invocation with a usage error

### Requirement: CLI any range `usage.cli-any-range`

The `usage` command SHALL answer any period from the usage store, including
`--all`, without the 30-day limit. The plugin and the dashboard keep their 30-day
limit. For a period of at most 30 days, the command's recorded tokens and USD
SHALL equal the plugin's live read for the same period and grouping: tokens
exactly, USD within float rounding.

#### Scenario: Long period

- **GIVEN** a period longer than 30 days
- **WHEN** the report is requested
- **THEN** the full period is answered from the store with no range error

#### Scenario: Thirty days match the plugin

- **GIVEN** a period of at most 30 days
- **WHEN** the command's totals are compared with the plugin's live read for the
  same period
- **THEN** the tokens match exactly and the recorded USD matches within float
  rounding

### Requirement: CLI groupings `usage.cli-groupings`

`usage --by` SHALL group by model, agent, tree, project, day, week or month.
A tree group is a session tree: its root and every subagent, keyed by the
root's ID and named by the root's title, which is read live. `cache --by session`
stays per session; only `usage` groups by tree. A project group is
the project path kept in the store, and `unknown` when the session has none. A
day, week or month group is a local calendar date in `--tz`; a week is keyed by
its Monday. Groups SHALL be sorted by descending tokens, then ascending key.

#### Scenario: Subagent usage counts under its root

- **GIVEN** a root session and a subagent that it started
- **WHEN** the report groups by tree
- **THEN** the subagent's tokens and recorded USD are part of the root's group

#### Scenario: Local days

- **GIVEN** a request at 02:10 UTC on 20 December and `--tz Pacific/Honolulu`
- **WHEN** the report groups by day
- **THEN** the request falls in the 19 December group

### Requirement: Stable JSON report `usage.cli-report-json`

With `--json`, the CLI SHALL write one UTF-8 JSON object and newline to stdout,
without mixed diagnostics, using version 1 fields `schemaVersion`, `groupBy`,
`period` (`from`, `to`, `timeZone`, `kind`), `totals` (`tokens`, `recordedUsd`)
and `groups` rows (`key`, `name`, `tokens`, `recordedUsd`) sorted by descending
tokens then ascending key. Totals and groups cover the whole scope, not chart
slices. The version 1 fields keep their names and meaning. The report adds
`syncedAt`, the ISO 8601 time of the last refresh or null, which is an additive
field and does not change the version. Dates and names are strings, tokens are non-negative integers, and USD
values are numbers. The report also adds `unpriced` to `totals` and to each group, and a top-level
`compaction` block (see `usage.cli-compactions`); both are additive and keep the version. The
report also adds `requests`, the usable requests of each group and of the totals, and the text
table gains a Requests column. Both are additive and keep the version.

#### Scenario: JSON contract and totals

- **GIVEN** usage exists in multiple models or agents
- **WHEN** a JSON report is requested
- **THEN** it reports the selected grouping, resolved dates and time zone,
  complete groups, and exact totals that equal the sum of those groups

#### Scenario: No usage

- **GIVEN** the selected period has no usage
- **WHEN** a JSON report is requested
- **THEN** it returns the version 1 schema with zero totals and an empty groups
  array

### Requirement: Token types per group `usage.cli-token-types`

Each group in `usage --json` SHALL add `tokenTypes`, the five counts that make up its tokens:
`input`, `output`, `reasoning`, `cacheRead` and `cacheWrite`. They sum to the group's `tokens`,
and they are summed the same way in every grouping, including `day`, `week` and `month` and the
tree groups. The field is additive and keeps the version.

#### Scenario: Token types add up

- **GIVEN** a group with requests that have input, output, reasoning and cache tokens
- **WHEN** `usage --json` runs
- **THEN** the group's `tokenTypes` sum to its `tokens`

### Requirement: Temp directories `usage.cli-temp-directories`

The store reports `usage`, `sessions`, `session`, `cache`, `drivers`, `context` and `events` SHALL
leave out sessions whose directory is under a system temp root (`/tmp`, `/var/tmp` or the OS temp
directory), so they count the same sessions. `--include-temp` SHALL count them. The `--api-pricing` estimates of `usage` and `sessions` SHALL leave
out the same sessions, so an estimate and its totals cover the same sessions. Without it, the
JSON reports `excluded.temporaryDirectory` (the number of such sessions that had usage or rows in
the period, or in the tree for `session`) and the text says so with `Excluded:`. With
`--include-temp`, `excluded.temporaryDirectory` is 0. The store records the temp status of each
session when it loads it, so the dashboard and the plugin, which do not use the store's flag, are
unchanged.

#### Scenario: Eval sessions in temp directories

- **GIVEN** one session ran in `/tmp` and one in a project directory
- **WHEN** `usage --json` runs without `--include-temp`
- **THEN** the totals cover only the project session, and `excluded.temporaryDirectory` is 1

### Requirement: Price a route as another model `usage.cli-price-as`

With `--api-pricing`, `usage --price-as provider/model=provider/model[,…]` SHALL price each named
route at the list rates of the target model. Both sides are `provider/model`, and every rate is keyed
by its provider and model, so the same model name on two providers never shares a rate. A route is
`provider/model` on an eligible route (`openai` or `claude-agent`), and a matching route counts as
priced whatever its credential. The estimate is a **list-price equivalent**, not an invoice, and the
output says so: the text prints a note, and the JSON names the pairs under `apiPricing.priceAs` as
`{from, to}`. The text note also says that Anthropic cache writes use the 5-minute rate, when a
target is Anthropic, because OpenCode does not record a write's lifetime.

`sessions` and `session` take the same `--price-as` pairs, with the same checks and errors.

Errors, each before any estimate is printed, all exit 2:

- The target's provider is not a models.dev provider ID (lowercase letters, digits and hyphens); the
  check runs before any read.
- The target's provider is a models.dev 404 and has no cached rates. The message names the provider.
  A target whose provider has cached rates is priced from the cache even when models.dev now returns 404. The cache is then marked stale.
- A source route has no request in the period. A silent no-op would hide a mistyped route.
- `--price-as` is given without `--api-pricing`.

Without `--price-as`, a provider that models.dev lists no catalog for is never an error. Its routes
are unpriced, as the estimate of any other unknown route is.

A provider's catalog is read once a day from its own models.dev shard, and only when a route needs
it. If a shard cannot be read now (a network error, or a shard that does not match its expected
shape), only the routes that need that provider are unpriced. The other routes still get their
estimate, and `apiPricing.status` stays `available` while any route is priced. The JSON carries
`unavailable` only when no route could be priced for that reason. An OpenAI request whose message
records no credential is an unknown route, as are the claude-agent requests when no pair names them;
naming its model as its own target (`openai/M=openai/M`) prices those requests at that model's list
rates. No mapping is built in: the repository ships no personal route. The database is OpenCode's
own: `OPENCODE_DB` names it when `--database` is not given, and `--database` wins over it.

#### Scenario: A claude-agent route

- **GIVEN** requests on `claude-agent/x`, which the estimate counts as an unknown route
- **WHEN** `usage --api-pricing --price-as claude-agent/x=anthropic/y --json` runs
- **THEN** those requests are priced at `anthropic/y`'s list rates, and `apiPricing.priceAs` names
  the pair

### Requirement: CLI JSON estimate `usage.cli-pricing-json`

When `--api-pricing` is selected, the CLI SHALL include `apiPricing` in JSON
with `status` (`available` or `unavailable`), a numeric `estimateUsd` only
when available, and `coverage` counts for `priced`, `unpriced` and
`unknownRoute` usage in the same scope.

#### Scenario: Estimate shape

- **GIVEN** API pricing was enabled
- **WHEN** JSON output is produced
- **THEN** the optional estimate and its coverage are separate from
  `totals.recordedUsd`

### Requirement: CLI text report `usage.cli-report-text`

Without `--json`, the CLI SHALL print the same grouping, resolved local dates
and zone, exact recorded token and USD totals, and groups as a human-readable
table, identifying an empty scope without treating it as an error. `--limit`
(default 50) bounds the printed rows, and a note says how many were cut. JSON
keeps every group, so `--limit` with `--json` is an argument error.

#### Scenario: Human-readable scope

- **GIVEN** a non-empty report
- **WHEN** text output is requested
- **THEN** the output identifies the time zone, dates, grouping and exact
  recorded totals as well as the group rows

#### Scenario: Preserve sub-cent recorded USD

- **GIVEN** a recorded amount is less than one cent
- **WHEN** text output is requested
- **THEN** the amount is not rounded to zero or to whole cents

### Requirement: CLI error exits `usage.cli-errors`

The CLI SHALL exit 0 for any completed report, 2 for invalid arguments, dates,
or time zone, and 1 for database, unsupported-schema or missing-store failures; on failure it writes a concise stderr diagnostic and no partial
stdout report, including in JSON mode.

#### Scenario: Invalid invocation

- **GIVEN** an invalid period combination
- **WHEN** the command exits
- **THEN** it exits 2, writes a usage diagnostic to standard error and writes
  no report to standard output

#### Scenario: Database failure

- **GIVEN** the selected database is missing or has an unsupported schema
- **WHEN** the command exits
- **THEN** it exits 1 with a concise diagnostic and no partial report

#### Scenario: Missing store with no refresh

- **GIVEN** the user passes `--no-sync` and the store has not been built
- **WHEN** the command exits
- **THEN** it exits 1 and says to run `usage-explorer sync`, and writes no store

#### Scenario: Unexpected worker failure

- **GIVEN** a database reader fails with an unexpected internal error
- **WHEN** the command exits
- **THEN** it writes a generic diagnostic without exposing internal details

### Requirement: CLI session trees `usage.cli-sessions`

`usage-explorer sessions` SHALL list the session trees with usage in the period,
largest first by `--sort cost|tokens|resent` (default `tokens`), with each tree's
root ID, title, project path, requests, tokens, recorded USD, re-sent tokens,
misses and last active time. Re-sent tokens and misses come from the cache rule
saved in the store. Titles are read live. It SHALL print a totals line over every
tree, cut rows at `--limit` (default 50) with a note, and accept the same period,
zone, store and output options as `usage`. `--json` writes version 1 with
`schemaVersion`, `sort`, `period`, `syncedAt`, `totals`, `sessions`, and
`truncated`. Each tree and the totals also carry `unpriced` (see `usage.cli-unpriced`),
and the JSON carries a `compaction` block (see `usage.cli-compactions`).

`--sort start|end|busy|tool` orders by the tree's first request, last request, busy time
(time any work covers) or tool run time (finished calls, subagent and question calls left out),
latest or largest first. Each row adds `startedAt`, `endedAt`, `busyMs` and `toolMs` in JSON,
and Start, End, Busy and Tool time columns after the existing ones in text.

With `--sort cost`, when more than half the trees have no recorded cost, the report says the
cost order does not rank them and that their order falls to tokens. The note is in `notes` in
JSON and under the table in text. Other sorts never print it.

`--api-pricing` adds an API-price estimate per printed tree (`apiUsd`, `null` when no request
could be priced) and for the whole period in the totals. Each tree also has `apiCoverage` (`priced`, `unpriced`, `unknownRoute` counts), and a figure that leaves out a request is marked partial in text. It follows the same rules as
`usage.cli-pricing-json`.

With `--api-pricing --sort cost`, the trees rank by recorded USD plus their API-price estimate, largest
first. The two figures never count the same request: the estimate prices only requests whose recorded
cost is zero, and a zero recorded cost adds nothing to the recorded USD. So the sum counts each request
at most once. The sum is a ranking key, not a cost: the printed figures stay separate. The header names
the basis as `recorded cost + API-price estimate`.

A recorded cost of 0 on a request that used tokens is unknown, not free. Any group that holds
one shows a dash in text, not `$0.00`. JSON keeps the number and the `unpriced` count.

#### Scenario: Costliest trees first

- **GIVEN** three session trees with different costs
- **WHEN** the user runs `sessions --sort cost`
- **THEN** the tree with the highest recorded USD is listed first

### Requirement: CLI session tree `usage.cli-session`

`usage-explorer session <id>` SHALL show the session tree that holds the given
session: its root and every subagent, in tree order, one row per session with its
usage in the period. The period defaults to the whole history. A session ID that
the store does not hold SHALL exit 1 with a message naming it, not an empty tree.

Each row SHALL also give the session's `agent` (of its first request, or null),
`models` (each `provider/model` it used, in order of first use), `start` and `end`
(the first request's start and the last request's end, ISO 8601 or null),
`unpriced` (see `usage.cli-unpriced`), `toolMs` (run time of its tool calls,
excluding subagent calls, whose time is the child's own work) and `compactions`
(the count in the period) and `questionMs` (run time of its questions to the user, a wait
for the user and not tool time). The totals SHALL add `unpriced`, `toolMs` and `questionMs`, and
the JSON SHALL add a top-level `compaction` block; all are additive to version 1. Each compaction
is counted once, in that block, even when a fork inherited it. The JSON `root` names the root's
`id`, `title` and `project` path; the text header names the root's title.

#### Scenario: Naming a subagent

- **GIVEN** a subagent's session ID
- **WHEN** the user runs `session <id>`
- **THEN** the output is the whole tree that holds that subagent, and the JSON
  `requested` field names the ID the user gave

#### Scenario: Tool time leaves out delegation

- **GIVEN** a root session whose subagent call ran for 40 seconds and whose own shell calls took 40 seconds
- **WHEN** the user runs `session <id> --json`
- **THEN** the root's `toolMs` is 40 seconds, not 80

The JSON adds `wall` (the tree's `startedAt` and `endedAt`, and `wallMs`, `busyMs`, `toolBusyMs`,
`modelMs`, `waitingUserMs` and `idleMs`), `agentModels` and `delegations`. The text puts these
below the table. The wall split adds up: busy time, time waiting on the user and idle time
together make the wall time. Busy time is any time a request, a compaction or a finished tool
call covers, counted once. Tool time is the part of busy time with a tool call running (a
subagent or question call does not count). Model time is the rest of busy time. A question's run
time and each user turn's wait are waits for the user, outside busy time. The window runs from the
first request to the last thing the tree did or waited for.

`agentModels` rolls up the usable requests by agent and model: `requests`, `tokens`,
`meanPrompt` (the mean of each request's prompt, which is its fresh input plus cache reads and
writes, rounded) and `peakPrompt` (the largest prompt). `delegations` counts the subagent calls
each agent made, and `resumes` counts those that ran a child session an earlier call had already
run.

### Requirement: Session time is real time `usage.cli-session-wall`

Busy, tool and wall time, the start and end, and the timeline of a tree SHALL be clipped to the
period. Time before the period's start, or after its end, is not counted, and a timeline entry outside
the period is left out. A zero-length instant, such as a user turn or a zero-length request, stays
inside the window. A clipped span with no length is dropped.

A request is stale when it runs over two hours and has no tokens, or ends `error`. A call is stale
when it runs over two hours, did not end `ok`, and reported no exit status. A call that reported an
exit status is real time, however long it ran. Stale runs count no busy time and do not set the first
or last request. Their tokens and cost stay in the totals.

`session <id> --api-pricing` prices the whole tree: every request of the tree in the period, on the
credential routes, with `--price-as` applied. Its JSON carries `apiPricing` and the `priceAs` pairs,
as `usage` does. `--api-pricing` cannot be combined with `--timeline`, and that exits 2.

#### Scenario: A failed long command

- **GIVEN** a shell call that ran 42 hours, ended `error`, and reported exit status 1
- **THEN** its 42 hours count as tool run time

#### Scenario: A stale request

- **GIVEN** a request that runs for three hours and has no tokens
- **THEN** it counts no busy time, and its tokens and cost stay in the totals

### Requirement: Waiting inside busy time `usage.cli-session-waits`

The wall split SHALL also give `waitingMs` and `mixedWaitMs`. Both are parts of busy time, so they are
never added to the wall. Work lies between two figures: busy time less both (`busyMs − waitingMs −
mixedWaitMs`) is a lower bound, and busy time less the waiting alone (`busyMs − waitingMs`) is an upper
bound. The lower bound holds because `mixedWaitMs` can include work that a mixed call did. A shell call is a **waiting** call when every
part of its command only sleeps or watches (`sleep`, `watch`, `wait`, `gh … watch`, `gh … --watch`), or is
a poll: a `while` or `until` loop that sleeps, whose condition and read-only checks (`curl`, `grep`,
`test`, `gh run view`, `gh pr checks`, …) only ask whether something is done yet. `--watch` counts only
for `gh`. A `cd`, a loop header and `break` are structure, not work. Its run time counts in `waitingMs`.

A call that mixes waiting with work (`pnpm test && sleep 5`), or a `flock` whose run time covers both the
wait for a lock and the work under it, is a **mixed** call. Its run time counts in `mixedWaitMs`, which is
an upper bound: the waiting inside it cannot be told apart from its work. Waits for the user are not
waiting calls; they stay in `waitingUserMs`. The classifier reads the whole masked command, split on
`&&`, `||`, `;`, `|`, `&` and newlines, without parsing quotes, so a separator inside a quoted string
splits it too.

#### Scenario: A sleep call

- **GIVEN** a shell call `sleep 30` that ran 30 seconds inside a request
- **WHEN** the user runs `session <id> --json`
- **THEN** `waitingMs` is 30 seconds, and `busyMs` still includes those 30 seconds

#### Scenario: A mixed call

- **GIVEN** a shell call `pnpm test && sleep 20` that ran 20 seconds
- **THEN** it counts in `mixedWaitMs` and not in `waitingMs`

### Requirement: API-price estimate per agent and model row `usage.cli-session-row-prices`

With `--api-pricing`, each row of `agentModels` SHALL carry `apiPricing` (`usd`, null when no request
in the row could be priced, and `coverage` with `priced`, `unpriced` and `unknownRoute`), and the text
table SHALL add an `API-price estimate` column. A row is one agent's requests on one model in the tree
and period, priced as the tree estimate prices them, with `--price-as` applied. A partly priced row
is marked as partial, as the tree figure is. Rows are not estimated for each child session: the
estimate has no scope for one session without its subagents, so a child's figure would include its own
children's and add up wrongly. Each request is in exactly one row, so the rows' USD figures add up to
the tree estimate. The rows are estimates, not invoices.

#### Scenario: A row with an unlisted model

- **GIVEN** a row whose model has no rate
- **WHEN** the user runs `session <id> --api-pricing --json`
- **THEN** its `usd` is null and its `coverage.unpriced` counts its requests

### Requirement: CLI session timeline `usage.cli-session-timeline`

`usage-explorer session <id> --timeline` SHALL list the tree's entries in time
order: each request (its start, duration, model, agent, tokens and recorded USD),
each tool call (its tool name, run time and status), each user turn (with the
idle time before it, `waitMs`), each subagent result returned to a session, and
each compaction (its tokens and recorded USD, outside the totals). A user turn waits 0 while
any counted work covers its moment: a request (usable or not), a tool call other than a
question, or a compaction. A question's run time is a wait for the user, so it does not cover
a moment. Turns in a child session are not listed, since the child runs because its parent
asked it to. It SHALL NOT
print message text, tool input, command text, file paths or titles of messages.
`--limit` keeps the first entries and notes the cut. `--json` writes version 1 with
`schemaVersion`, `requested`, `root`, `period`, `syncedAt`, `entries` and `truncated`.

#### Scenario: A user turn after idle time

- **GIVEN** a session whose last request ended 19 minutes before the next user turn
- **WHEN** the user runs `session <id> --timeline`
- **THEN** that turn's `waitMs` is 19 minutes

#### Scenario: A user turn inside a long request

- **GIVEN** a request that ran from 60 minutes ago to 20 minutes ago, and a user turn 40 minutes ago
- **WHEN** the user runs `session <id> --timeline --json`
- **THEN** that turn's `waitMs` is 0

#### Scenario: No content in the timeline

- **GIVEN** a tool call with a shell command in its input
- **WHEN** the timeline is printed in text or JSON
- **THEN** the command text does not appear in the output

### Requirement: Unpriced requests `usage.cli-unpriced`

A request SHALL count as unpriced when it is usable (see `usage.counts-assistant`),
has tokens, and has a recorded cost of 0. Its $0 is not a free request, so the CLI
SHALL count unpriced requests apart in `usage`, `sessions` and `session`: in the
totals and per group or tree, and in the text header. The recorded USD total is
unchanged. An unpriced request is not a cost estimate; it is a count of requests
whose cost is not known.

#### Scenario: Zero cost with tokens

- **GIVEN** a request with 2,850 tokens and a recorded cost of 0
- **WHEN** `usage --json` runs over its period
- **THEN** `totals.unpriced` counts it and its recorded USD adds $0

### Requirement: Compactions `usage.cli-compactions`

A compaction (a message of type `compaction`) SHALL be reported apart from usage:
its count, recorded USD and tokens appear in a `compaction` block (`count`,
`recordedUsd`, `tokens`) and in the text beside the totals, marked as outside the
totals. Compaction messages stay out of the usage totals, as `usage.counts-assistant`
requires.

#### Scenario: Compaction cost shown separately

- **GIVEN** a period with one compaction costing $0.20 and requests totalling $0.635
- **WHEN** `usage --json` runs
- **THEN** `totals.recordedUsd` is $0.635 and `compaction.recordedUsd` is $0.20

### Requirement: Explicit separate API estimate `usage.standalone-api-estimate`

Both standalone entry points SHALL omit estimates and make no pricing request
unless `--api-pricing` is supplied; when enabled, an estimate is separate from
recorded USD, covers the same scope, and includes priced/unpriced/unknown
coverage or an unavailable status rather than a false zero.

#### Scenario: Pricing is off by default

- **GIVEN** the user does not supply `--api-pricing`
- **WHEN** either standalone view is opened or reported
- **THEN** there is no estimate and no pricing request

#### Scenario: Same-scope estimate

- **GIVEN** pricing is enabled and only part of the selected scope can be
  priced
- **WHEN** a report or view is produced
- **THEN** the estimate and priced/unpriced/unknown coverage describe that
  same scope, separately from recorded USD

#### Scenario: No usable estimate

- **GIVEN** pricing is enabled but no message in the requested scope has a
  usable rate
- **WHEN** a report or view is produced
- **THEN** the estimate is marked unavailable, not shown as a zero-dollar
  estimate

### Requirement: Standalone dashboard command `usage.serve-command`

The system SHALL provide read-only `usage-explorer serve`, accepting optional
`--port`, `--database <path>` and `--api-pricing` (off by default), binding only
to `127.0.0.1`, and reading one selected or default OpenCode database without
plan limits, fleet or bridge behavior.

#### Scenario: Default local server

- **GIVEN** the user runs `usage-explorer serve` without options
- **WHEN** the server starts
- **THEN** it serves the dashboard on `127.0.0.1` using OpenCode's database
  with estimates disabled

#### Scenario: Custom port and database

- **GIVEN** the user supplies a port and `--database`
- **WHEN** the server starts
- **THEN** it binds that port on `127.0.0.1` and reads the selected database
  read-only

### Requirement: Built dashboard assets `usage.serve-built-assets`

The dashboard SHALL serve built assets resolved from the installed checkout,
independent of cwd and without starting Vite, while the existing Rune and
preview entry points remain available.

#### Scenario: Start outside the checkout

- **GIVEN** the executable is started from a directory other than the
  checkout
- **WHEN** the dashboard is opened
- **THEN** its built assets load without a Vite process

#### Scenario: Existing entry points

- **GIVEN** the standalone commands are installed
- **WHEN** the existing Rune panel or preview is used
- **THEN** each existing entry point remains independently usable

### Requirement: Same-origin bounded local API `usage.serve-api`

The dashboard server SHALL expose only bounded, allowlisted read-only usage
operations, rejecting unknown routes, invalid or over-30-day scopes, excessive
lists and caller-selected database paths before a read; it exposes no raw
rows, credentials, arbitrary filesystem access or writes, validates Host and
any Origin as same-origin, and enables no CORS.

#### Scenario: Allowed bounded report

- **GIVEN** a valid allowlisted request for at most 30 days
- **WHEN** the browser requests dashboard data
- **THEN** the server returns aggregated usage from the configured database

#### Scenario: Host or Origin mismatch

- **GIVEN** a request has a mismatched Host or a cross-origin Origin
- **WHEN** it reaches the dashboard API
- **THEN** the server rejects it without returning usage data

#### Scenario: Unbounded or unknown request

- **GIVEN** a request uses an unknown route, requests more than 30 days, or
  includes a caller-selected database path
- **WHEN** it reaches the dashboard API
- **THEN** the server rejects it without querying usage

### Requirement: Shared usage lifecycle `usage.standalone-shared-core`

The CLI and dashboard SHALL use one owned usage/database lifecycle for
resolution, read-only access, validation, period handling, existing counting
rules and exact grouped totals, without duplicate queries or chart-slice
totals; Rune keeps the same usage definitions.

#### Scenario: Same usage rules

- **GIVEN** the CLI, dashboard and Rune panel request the same database and
  time scope
- **WHEN** their exact totals are compared
  - **THEN** recorded token and USD totals match

### Requirement: Exact standalone totals `usage.serve-exact-totals`

The standalone dashboard SHALL return complete model and agent reports from
the same uncapped usage read as its bounded chart response, without changing
the Rune wire contract. Whole-period dashboard totals and exact report rows
agree with the CLI.

#### Scenario: Chart slice cap

- **GIVEN** usage spans more chart slices than one response can display
- **WHEN** the standalone dashboard loads the whole period
- **THEN** its full-period totals and complete report still match the CLI, even
  when the chart omits whole earlier buckets

## Related requirements

- [`usage.counting-rules`](data.md)
- [`usage.window-max-30-days`](data.md)
- [`usage.cost-definition`](index.md)
- [`usage.subscription-api-estimate`](totals.md)
- [`usage.time-picker-shared-consumers`](time-picker.md)
