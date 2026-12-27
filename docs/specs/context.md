# Starting Context Specification

## Purpose

The starting context report shows what an agent's first request carries before
it does any work, and how much of that is skill descriptions. It also shows
which skills the list advertised and which were ever loaded, so a user can see
which skills cost tokens without being used. The CLI command is
`usage-explorer context`. It reads OpenCode's database directly and keeps no
store.

## Requirements

### Requirement: Command and period `context.cli-command`

The CLI SHALL provide `usage-explorer context`, accepting one period (`--last
Nd` for 1 to 90 days, default 7 days; `--this-week`; or both `--from` and
`--to`), `--tz`, `--database`, `--json`, `--limit N` (skill rows, default 25,
from 1 to 10,000), `--ratio N` and `--include-temp`. Unknown and repeated flags
are usage errors.

#### Scenario: Default period

- **GIVEN** the user runs `usage-explorer context` without a period
- **WHEN** the report is produced
- **THEN** it covers the last seven rolling days ending now

#### Scenario: Long periods

- **GIVEN** the user asks for 90 days
- **WHEN** the report is produced
- **THEN** all 90 rolling days are reported

- **GIVEN** the user asks for more than 90 days
- **WHEN** the arguments are validated
- **THEN** the command rejects the period with a usage error and reads nothing

The 30-day limit of `usage` and the plugin is unchanged.

### Requirement: Session set `context.session-set`

A session SHALL be in the session set when its first counted request, the first
assistant message that carries tokens and a model, falls inside the period. A
session that started before the period is left out, even if it made later
requests in it. A fork (a session with `fork_session_id`) is left out, because it
copies its parent's history, so its first request is not a fresh start. Left-out
forks are counted and reported as `excluded.forked`.

The session set gives the advertised skill lists and the per-session figures.
It does not limit the skill loads (see `context.skills`).

#### Scenario: A session that started before the period

- **GIVEN** a session whose first request is before the period and whose later
  requests are inside it
- **WHEN** the report is produced
- **THEN** the session is not in the session set, and its loads still count
  (see `context.skills`)

#### Scenario: A fork

- **GIVEN** a fork whose first request is inside the period
- **WHEN** the report is produced
- **THEN** it is left out of the session set and counted in `excluded.forked`

### Requirement: Measured starting context `context.measured-start`

The starting context of a session SHALL be the measured prompt of its first
counted request: input + cache read + cache write. It is not estimated and
includes the first user message and everything else in the prompt. A session
whose first counted request carries no prompt tokens has no measured start; it
is left out, and the report counts how many.

#### Scenario: Measured start

- **GIVEN** a first request with 1,000 input, 2,000 cache read and 30,000 cache
  write tokens
- **WHEN** the report is produced
- **THEN** that session's measured start is 33,000 tokens

### Requirement: Estimated parts `context.estimated-parts`

The skill list, each other instruction key, and the first user message SHALL
be estimated from characters at one ratio for prompt text, 0.25 tokens per
character (`PROMPT_TOKENS_PER_CHAR`). The skill list is the rendered
`<available_skills>` text, one `<skill>` entry per skill with its id, name and
description. Other instruction keys count the strings inside their values. The
rest is the measured start minus these parts: the base prompt and tool schemas.

Method: 0.25 is the conventional figure for English prose. The repository's
0.41 is fitted on tool-result growth, so it is not used here. One ratio is used
for all prompt parts. A rest that comes out negative means the estimates
overshoot the measured prompt for that group, which is a sign to test `--ratio`.
Skill shares are estimates, not exact figures.

#### Scenario: Estimates are labelled

- **GIVEN** any report
- **WHEN** it is printed or written as JSON
- **THEN** the measured start and each estimated column are labelled as such,
  and the ratio in use is stated

### Requirement: Ratio override `context.ratio`

`--ratio N` SHALL set tokens per character for the estimates, from 0.05 to 1,
default 0.25. The value in use SHALL be printed in text and reported in JSON as
`method.tokensPerChar`. The flag exists to test the method, not to tune results.

#### Scenario: Override is reported

- **GIVEN** the user supplies `--ratio 0.5`
- **WHEN** the report is produced
- **THEN** every estimated part scales with the ratio and the output states 0.5

### Requirement: Temporary directories `context.temp-directories`

Sessions whose directory is under a system temp root (`/tmp`, `/var/tmp`, or the
OS temp directory) SHALL be left out by default, because they are eval and
scratch runs whose instruction records differ from the user's work. The number
left out SHALL be printed in text and reported in JSON as
`excluded.temporaryDirectory`. `--include-temp` SHALL count them. Their skill
loads SHALL follow the same rule.

#### Scenario: Eval sessions in temp directories

- **GIVEN** sessions run in a temp directory and sessions run in a project
- **WHEN** the report is produced without `--include-temp`
- **THEN** only the project sessions count, and the output says how many temp
  sessions were left out

### Requirement: Compaction excluded from estimates `context.compaction`

A session with a compaction SHALL keep its measured start, because its first
request is still the start. Its instruction record covers a later epoch, so its
estimated parts SHALL be left out and it SHALL be counted as compacted.

#### Scenario: A compacted session

- **GIVEN** a session with a compaction message
- **WHEN** the report is produced
- **THEN** its measured start counts in the measured medians, its estimates do
  not, and the report states how many sessions were compacted

### Requirement: Visible coverage `context.coverage`

Every group SHALL state its sessions, how many have estimates, how many were
compacted, how many have no instruction record, and how many estimated sessions
have no skill list. A session with no skill list, or with no record, SHALL count
as a zero skill list. It SHALL NOT be dropped.

#### Scenario: Zero-list sessions

- **GIVEN** a session whose record has no skill list
- **WHEN** the report is produced
- **THEN** its skill list counts as 0 in the medians and the coverage counts it

### Requirement: Group rows `context.groups`

The report SHALL have rows for all sessions, main sessions, subagent sessions,
and then each agent name, ordered by session count and then name. Each row
gives the median measured start and the medians of the estimated parts over the
estimated sessions. The skill share is the median of skill tokens divided by
measured start, per session.

#### Scenario: Agent rows

- **GIVEN** sessions from more than one agent
- **WHEN** the report is produced
- **THEN** each agent has its own row and the main and subagent rows cover the
  same sessions as the all row

### Requirement: Skill cost and loads `context.skills`

A load SHALL be a completed `skill` tool call or a user invocation of a skill
by name, made in the period, from any session that is not left out as a temp
session. A failed or unfinished call is not a load. A user invocation is stored
on the user message as `skills[].id`. Loads follow the same counting rule as
usage: a forked session's copied history does not count again.

Each skill row SHALL give: its estimated entry tokens per session (median over
the estimated sessions that advertised it); how many session-set sessions
advertised it; its tokens summed once per advertising session; its share of the
list; its completed loads; and its user invocations. Rows SHALL be sorted by
the summed tokens, then by name. A skill loaded or invoked but never advertised
SHALL appear with no per-session cost.

A skill is never loaded when it is advertised in the session set and has zero
completed loads and zero user invocations in the period.

Totals SHALL be labelled as summed once per session, not per request: a skill's
list cost is its entry counted once in each session that advertised it. The
never-loaded line SHALL give the count, the summed tokens, the share of the
session list tokens, and the median per estimated session of the never-loaded
skills' entry tokens. Per-session cost comes first, because it is what a user
feels.

#### Scenario: Load from an out-of-session start

- **GIVEN** a session that started before the period and made a completed skill
  call inside it
- **WHEN** the report is produced
- **THEN** the call counts as a load of that skill

#### Scenario: Failed call and user invocation

- **GIVEN** a failed skill call, and a skill the user invoked by name
- **WHEN** the report is produced
- **THEN** the failed call does not count, and the invoked skill is not never-loaded

#### Scenario: Advertised but never loaded

- **GIVEN** a skill advertised in the session set with no completed loads and no
  user invocations in the period
- **WHEN** the report is produced
- **THEN** it is counted in the never-loaded count and in its per-session cost

### Requirement: Schema check `context.schema`

The command SHALL check the instruction tables it reads before it reads any
session. A database without them SHALL fail with the same unsupported-schema
message as the other commands, naming the missing table. A stored value that no
longer decodes SHALL fail the same way rather than being estimated.

#### Scenario: Missing instruction records

- **GIVEN** a database without `instruction_state` or `instruction_blob`
- **WHEN** the command runs
- **THEN** it exits 1 with a diagnostic naming the missing table and writes no
  report

### Requirement: Output `context.output`

Text output SHALL show the period, the time zone and the session count first,
then the group table, the skill table, the never-loaded line and the notes. With
`--json`, the output SHALL be one object with `schemaVersion` (1), `kind`
(`starting-context`), `period`, `method` (`tokensPerChar` and the definitions of
measured and estimated), `includeTemp`, `excluded` (`temporaryDirectory`,
`unmeasured`, `forked`), `groups`, `skills` (`total`, `shown`, `rows` with
`advertised`, `loads`, `invoked`, `sessionTokens`), `neverLoaded` (`count`,
`sessionTokens`, `shareOfList`, `perSession`) and `sessionListTokens`.

#### Scenario: JSON shape

- **GIVEN** `--json`
- **WHEN** the report is written
- **THEN** it is one object with `schemaVersion` 1 and no mixed diagnostics on
  standard output
