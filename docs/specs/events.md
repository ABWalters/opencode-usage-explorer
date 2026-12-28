# CLI events

## Purpose

`usage-explorer events` lists what happened in the session trees of a period, one event per
line, so a person or an agent can answer "why was this slow, expensive or repeated" from the
command alone, without a SQL query. It sits beside `usage`, `sessions`, `session` and `drivers`,
which summarise; `events` gives the rows they add up. The store holds figures only. Tool calls and
text are read live from OpenCode's database on each run, masked, and never copied into the store.
Related: `standalone.md` (store reports and the timeline), `drivers.md` (what fills prompts and the
tool-time block), `cache.md` (the store), `compare.md`.

## Requirements

### Requirement: Versioned JSON lines `events.lines`

`events` SHALL write UTF-8 text with one JSON object per line and a newline after each. The first
line is a header with `type` `"header"`, `schemaVersion` `1`, `period` (`from`, `to`, `timeZone`,
`kind`), `syncedAt` (ISO 8601 or null), `text` (`off`, `clipped` or `full`), `includeTemp`,
`excluded` (`temporaryDirectory`) and `filter` (`session`, `types` and `agent`, each null when not
given). Every other line is one event row. The command takes no `--json` flag: its output is always
lines. Parsing one line never needs the next one. The command SHALL NOT print a line that is not an
object.

#### Scenario: The header comes first

- **GIVEN** a period with events
- **WHEN** `events` runs
- **THEN** the first line is the header with `schemaVersion` 1, and every later line is a row

### Requirement: Rows and their place in the tree `events.rows`

Every row SHALL carry `type`, `session`, `root`, `parent` (null for a root), `depth` (0 for a
root, one more for each step down), `agent`, `at` (ISO 8601) and `requestId`, the ID of the
assistant or user message it belongs to. A row's other fields depend on its type:

- `request`: `model` (`provider/model`), `tokens` (`input`, `output`, `reasoning`, `cacheRead`,
  `cacheWrite`), `recordedUsd` and `finish`. A usable request only.
- `tool`: `tool`, `group` (the shell group, such as `pnpm test`, or the tool name), `checkKind`
  (see `events.check-kind`), `status` (`ok`, `error`, `timeout` or `unfinished`), `exit` when
  not zero, `durationMs` (null when unfinished), `repeat` and `unchangedTree`. A question call has
  group `question`, which is a wait for the user, not work.
- `edit`: `tool` (`edit` or `write`), `kind` (`code` or `doc`), `changedLines` and `status`.
- `subagent`: `targetAgent`, `childId`, `resume`, `durationMs` and `status`.
- `compaction`: `model`, `promptBefore` (the input, cache read and cache write tokens of the last
  request in the same session before it, or null), `tokens`, `recordedUsd` and `durationMs`.
- `user`: no more fields by default.
- `assistant`: `finish` (only `stop`, the final reply, is printed) and `chars`.

#### Scenario: A subagent resumed

- **GIVEN** a session delegated twice to the same child
- **WHEN** `events` runs
- **THEN** the first subagent row has `resume` false and the second has `resume` true

#### Scenario: A compaction after a large prompt

- **GIVEN** a request whose prompt was 2,000 tokens, then a compaction in the same session
- **WHEN** `events` runs
- **THEN** the compaction row has `promptBefore` 2000

### Requirement: Check kind, repeat and unchanged tree `events.check-kind`

A shell call's `checkKind` SHALL be the first check word on its first line, a word that is not a
flag and not a path: `typecheck`, `lint`, `format`, `test`, `build` or `check` (for example
`tsc`, `oxlint`, `format:check`, `vitest` or `test`). A call with no check word has `checkKind` null.
Within a session, a shell call is a `repeat` when the same masked command ran earlier in that
session. A check is `unchangedTree` when an earlier check of the same kind ran in that session and
no successful `edit` or `write` came between the two. The first check of its kind is not unchanged.
These are judged from the command text and the order of calls, not from the git tree, so a change
made by a shell command (such as `git checkout`) is not seen. Those rows are marked with `null`
where they do not apply.

#### Scenario: A rerun with no edit between

- **GIVEN** `pnpm typecheck` ran, then `pnpm typecheck` ran again with no edit between
- **WHEN** `events` runs
- **THEN** the second row has `repeat` true and `unchangedTree` true

### Requirement: Edits name their kind and size `events.edits`

An `edit` or `write` call SHALL have `kind` `doc` when its file is Markdown, text, reStructuredText
or AsciiDoc (by extension), and `code` otherwise. `changedLines` SHALL be the lines an `edit`
replaced and wrote (old lines plus new lines), and the lines a `write` wrote. A line count is the
number of newline-separated pieces of the text; an empty text has 0.

#### Scenario: A doc write

- **GIVEN** a `write` to a `.md` file with two lines
- **WHEN** `events` runs
- **THEN** the edit row has `kind` `doc` and `changedLines` 2

### Requirement: Text is off by default `events.text`

By default `events` SHALL print no message text, command, input, path or error text. The shell
group, the tool name and the metadata above are printed. `--text` SHALL add text: the input of a
tool (`input`, a command, path or pattern), the path of an edit (`path`), the error of a failed
call (`error`), and the text of user messages (`text`) and of final assistant replies. Each text
SHALL be clipped to 300 characters, and the row SHALL carry `chars`, the full length. `--full-text`
SHALL add the whole text, up to 4000 characters, and implies `--text`. The header states the mode.
Every text is masked before it is printed: secrets are replaced with `***` by the same patterns the
tool-call tab uses. A text row never holds a value the masking does not cover, and a secret that
straddles the read cap may show partly; the cap is the limit that makes this rare.

#### Scenario: A secret in a message

- **GIVEN** a user message holding `token=` followed by a value
- **WHEN** `events --text` runs
- **THEN** the value is printed as `***`

#### Scenario: A long command

- **GIVEN** a command of 400 characters
- **WHEN** `events --text` runs
- **THEN** the input is 300 characters, and `events --full-text` prints all 400

### Requirement: Filters `events.filters`

`--session ID` SHALL keep only the session tree that holds the session; an unknown ID exits 2.
`--type LIST` SHALL keep only the listed event types, comma-separated from `request`, `tool`,
`edit`, `subagent`, `compaction`, `user` and `assistant`; an unknown name exits 2. `--agent NAME`
SHALL keep only rows of that agent. The period flags are those of the store reports (`--last`,
`--this-week`, `--from` with `--to`, `--all`, `--tz`), and `--no-sync` reads the store as it is.
Rows are in time order, oldest first.

#### Scenario: One tree, two types

- **GIVEN** a tree with requests and tool calls
- **WHEN** `events --session <id> --type tool` runs
- **THEN** only tool rows of that tree appear

### Requirement: Temp directories `events.temp`

Sessions in system temp directories are left out unless `--include-temp` is given, as
`usage.cli-temp-directories` describes; the header counts them.

### Requirement: Live reads, never stored `events.live`

Tool calls and text SHALL be read from OpenCode's database when the command runs, and the store
SHALL NOT hold them. Figures (requests, compactions, sessions, temp status) come from the store
after the usual refresh, unless `--no-sync` is given.

### Requirement: Output is built before it prints `events.streaming`

The command reads everything it needs first, then prints. It does not write rows one at a time, so a
read error prints no partial output.

## Limits

- The check kinds and the edit tools are a short list (`edit` and `write`). A check run by a
  command outside the list, or an edit made through a shell command, is not seen.
- `promptBefore` uses the requests of the period; a compaction whose previous request fell before
  the period has `null`.
- Subagent resumes are detected from the child session ID of earlier calls in the same period.
