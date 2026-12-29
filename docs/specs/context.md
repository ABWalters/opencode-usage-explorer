# Starting Context Specification

## Purpose

The starting context report shows what an agent's first request carries before
it does any work, and how much of that is skill descriptions. It also shows
which skills the list advertised and which were ever used, so a user can see
which skills cost tokens without being used. The CLI command is
`usage-explorer context`. It reads OpenCode's database directly and keeps no
store.

## Requirements

### Requirement: Command and period `context.cli-command`

The CLI SHALL provide `usage-explorer context`, accepting one period (`--last
Nd` for 1 to 90 days, default 7 days; `--this-week`; or both `--from` and
`--to`), `--tz`, `--database`, `--json`, `--limit N` (skill rows, default 25,
from 1 to 10,000), `--ratio N`, `--include-temp` and `--vs` (see [`compare.md`](compare.md)).
Unknown and repeated flags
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

A session SHALL be in the session set when its first counted message, the first
assistant message of the session, falls inside the period.
A session that started before the period is left out, even if it made later
requests in it. A fork (a session with `fork_session_id`) is left out, because it
copies its parent's history, so its first message is not a fresh start.
Left-out forks are counted and reported as `excluded.forked`.

The session set gives the advertised skill lists and the per-session figures.
It does not limit the skill uses (see `context.skills`).

#### Scenario: A session that started before the period

- **GIVEN** a session whose first message is before the period and whose later
  requests are inside it
- **WHEN** the report is produced
- **THEN** the session is not in the session set, and its skill uses still count
  (see `context.skills`)

#### Scenario: A fork

- **GIVEN** a fork whose first message is inside the period
- **WHEN** the report is produced
- **THEN** it is left out of the session set and counted in `excluded.forked`

### Requirement: Measured starting context `context.measured-start`

The starting context of a session SHALL be the measured prompt of its first
counted message: input + cache read + cache write. It is not estimated and
includes the first user message and everything else in the prompt.

The first counted message SHALL be a request with usage and a model. A session
whose first counted message has no usage or no model is unmeasured, even when a
later request in it has usage. The first step of a session is interrupted when it
has no usage, so the later request does not stand for the start. A session whose
measured prompt is zero is also unmeasured. The report counts unmeasured sessions
in `excluded.unmeasured`.

#### Scenario: Measured start

- **GIVEN** a first request with 1,000 input, 2,000 cache read and 30,000 cache
  write tokens
- **WHEN** the report is produced
- **THEN** that session's measured start is 33,000 tokens

#### Scenario: Interrupted first step

- **GIVEN** a session whose first assistant message has no usage, followed by a
  request with usage
- **WHEN** the report is produced
- **THEN** the session is unmeasured and is not in the session set

### Requirement: Estimated parts `context.estimated-parts`

The skill list, each other instruction key, and the first message SHALL be
estimated from characters at the session's ratio for prompt text. The ratio is per provider:
each provider that has a measured ratio (`PROMPT_TOKENS_PER_CHAR_BY_PROVIDER`) uses it, and every
other provider uses the default, 0.41 tokens per character (`PROMPT_TOKENS_PER_CHAR`). A session
uses the ratio of the provider of its first request. The report states the ratio each provider used
(`providerRatios` in JSON, `method.tokensPerCharByProvider`). One ratio cannot fit every tokenizer:
the default over-counts prompt text from some providers, and their estimated parts are scaled
down (see below).

- The skill list is the rendered `<available_skills>` text, as OpenCode renders
  it: the wrapper lines, then for each skill five lines (`<skill>`, `<id>`,
  `<name>`, `<description>`, `</skill>`) indented two spaces for the tags and four
  for the fields, all joined by newlines. An empty list renders as "No skills are
  currently available."
- Other instruction keys count the strings inside their values.
- The first message counts the characters of its text and of the text of each
  skill the user invoked in it. Invoked skill text is part of what the model reads
  first, so it is not in the rest.
- The rest is the measured start minus these parts: the base prompt and tool
  schemas.

Method: 0.41 is the default ratio, fitted on tool-result growth; it applies to providers with no measured ratio. The conventional
0.25 for English prose is not used. The per-provider ratios were measured on the prompts of real
sessions, not on tool results: within each agent, the measured prompt was regressed on the characters
of each estimated part, so an agent's base prompt and tool schemas do not count as skill text. The
values are in `PROMPT_TOKENS_PER_CHAR_BY_PROVIDER` in the code, so they are public. The sessions they
were measured on are the maintainer's own and are not in the repository, so the measurement cannot be
rerun from it. A provider with no
measured ratio keeps the default, and its scaled count shows where that default does not fit.

If the estimated parts add up to more than the measured prompt, they are scaled down in proportion
so that the rest is never negative. The report counts the sessions it scaled as `coverage.scaled`
and says so in its text. Many scaled sessions mean the ratio overshoots for those prompts, which is
a sign to test `--ratio`. Skill shares are estimates, not exact figures.

#### Scenario: Estimates are labelled

- **GIVEN** any report
- **WHEN** it is printed or written as JSON
- **THEN** the measured start and each estimated column are labelled as such,
  and the ratio in use is stated

#### Scenario: Invoked skill text is in the first message

- **GIVEN** a first user message with text and an invoked skill's text
- **WHEN** the report is produced
- **THEN** the first-message estimate counts both, and the rest is smaller by the
  same amount than without the invoked text

### Requirement: Ratio override `context.ratio`

`--ratio N` SHALL set tokens per character for the estimates of every provider, from 0.05 to 1. Without
it, each provider uses its own ratio (see `context.estimated-parts`). The value in use SHALL be printed
in text and reported in JSON: `method.tokensPerChar` is the override, or the default when there is none,
and `method.tokensPerCharByProvider` lists the ratio each provider used, empty under the override. The
flag exists to test the method, not to tune results.

#### Scenario: Override is reported

- **GIVEN** the user supplies `--ratio 0.5`
- **WHEN** the report is produced
- **THEN** every estimated part scales with the ratio and the output states 0.5

### Requirement: Temporary directories `context.temp-directories`

Sessions whose directory is under a system temp root (`/tmp`, `/var/tmp`, or the
OS temp directory) SHALL be left out by default, because they are eval and
scratch runs whose instruction records differ from the user's work. A directory
matches a root when it is the root or lies under it. Both are compared with `/`
as the separator, so Windows paths match, and drive letters are compared without
case on Windows. The number left out SHALL be printed in text and reported in
JSON as `excluded.temporaryDirectory`. `--include-temp` SHALL count them. Their
skill uses SHALL follow the same rule.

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
and then one row per agent name, ordered by session count and then name. Each row
has a `scope` and an `agent`. `scope` is `all`, `main`, `subagent` or `agent`;
`agent` is null for the first three and the agent's name for an `agent` row. The
two fields are kept apart, so an agent named `main`, `all` or `subagent` gets its
own `agent` row and never replaces a scope row.

A session's agent is the agent named on its first counted message, the same
message that gives the measured start. The session's current agent is not used.

Each row gives the median measured start and the medians of the estimated parts
over the estimated sessions. The skill share is the median of skill tokens divided
by measured start, per session.

#### Scenario: Agent rows

- **GIVEN** sessions from more than one agent
- **WHEN** the report is produced
- **THEN** each agent has its own row and the main and subagent rows cover the
  same sessions as the all row

#### Scenario: Agent named like a scope

- **GIVEN** a main session (no parent) whose first message names the agent `main`
- **WHEN** the report is produced
- **THEN** it counts in the `main` scope row and in the `agent` row named `main`

### Requirement: Skill uses `context.skills`

Two kinds of skill use are counted in the period:

- A **completed call** is a `skill` tool call whose status is completed, made in
  the period. A failed or unfinished call is not a completed call.
- A **user invocation** is a skill the user named in a user message in the period.

Both follow the usage counting rule: a fork's copied history does not count again.
A use counts from any session, including one that started before the period,
except a session left out as a temp session. The session set does not limit uses.

Each skill row SHALL give: `tokensPerSession`, the median estimated entry tokens
over the estimated sessions that advertised it; `advertised`, how many session-set
sessions advertised it; `summedListTokens`, its entry tokens summed once per
advertising session; `shareOfList`; `completedCalls`; and `userInvocations`. Rows
SHALL be sorted by `summedListTokens`, then by name. A skill used but never
advertised SHALL appear with no per-session cost.

A skill is **never used** when it is advertised in the session set and has zero
completed calls and zero user invocations in the period.

Totals SHALL be labelled as summed once per session, not per request: a skill's
list cost is its entry counted once in each session that advertised it. The
never-used line SHALL give the count, the summed list tokens, the share of the
session list tokens, and the median per estimated session of the never-used
skills' entry tokens. Per-session cost comes first, because it is what a user
feels.

#### Scenario: Completed call from an out-of-session start

- **GIVEN** a session that started before the period and made a completed skill
  call inside it
- **WHEN** the report is produced
- **THEN** the call counts as a completed call of that skill

#### Scenario: Failed call and user invocation

- **GIVEN** a failed skill call, and a skill the user invoked by name
- **WHEN** the report is produced
- **THEN** the failed call does not count, and the invoked skill is not never used

#### Scenario: Advertised but never used

- **GIVEN** a skill advertised in the session set with no completed calls and no
  user invocations in the period
- **WHEN** the report is produced
- **THEN** it is counted in the never-used count and in its per-session cost

### Requirement: Starting-context medians compared with `drivers` `context.drivers-difference`

`context` and `drivers` both report a starting-context median, and the two differ
on purpose. `context` takes sessions whose first counted message falls in the
period. It leaves out forks, temp directories and unmeasured sessions, and for an
even count it averages the two middle values. `drivers` takes the first request
with usage in each session whose first such request falls in the period. It skips
an interrupted first step, but it has no fork, temp or model check, so a fork's
copied history is counted. It counts a zero prompt as a value, and for an even
count it takes the upper middle value. Use `context` for the measured start of a
session's own work, and `drivers` for the prompts in its scope.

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
then the group table, the skill table, the never-used line and the notes. With
`--json`, the output SHALL be one object with `schemaVersion` (1), `kind`
(`starting-context`), `period`, `method` (`tokensPerChar` and the definitions of
measured and estimated), `includeTemp`, `excluded` (`temporaryDirectory`,
`unmeasured`, `forked`), `groups` (rows with `scope`, `agent` and the medians),
`skills` (`total`, `shown`, `rows` with `advertised`, `completedCalls`,
`userInvocations`, `summedListTokens`), `neverUsed` (`count`, `summedListTokens`,
`shareOfList`, `perSession`) and `sessionListTokens`.

#### Scenario: JSON shape

- **GIVEN** `--json`
- **WHEN** the report is written
- **THEN** it is one object with `schemaVersion` 1 and no mixed diagnostics on
  standard output
