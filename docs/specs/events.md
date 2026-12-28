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
  not zero, `durationMs` (null when unfinished), `repeat`, `unchangedTree`, `resultChars` (the
  length of the result text, the same count `drivers` uses) and `spilled` (see
  `events.tool-result-size`). A question call has group `question`, which is a wait for the user,
  not work.
- `edit`: `tool` (`edit`, `write` or `patch`), `kind` (`code` or `doc`), `changedLines` and
  `status`. `changedLines` is the added plus deleted lines of the metadata's `files` list (one entry
  per file, as OpenCode writes it for `edit` and `patch`);
  without that metadata it is the lines in the input (old plus new for `edit`, the content for
  `write`). A `patch` names its first file, and `kind` follows that file.
- `subagent`: `targetAgent`, `childId`, `resume`, `durationMs` and `status`.
- `compaction`: `model`, `promptBefore` (the input, cache read and cache write tokens of the last
  request in the same session before it, or null), `tokens`, `recordedUsd` and `durationMs`.
- `user`: `agent` is null, since no agent wrote a user message. `--agent` therefore leaves user rows
  out. No more fields by default.
- `assistant`: `finish` (only `stop`, the final reply, is printed).

`user` and `assistant` rows print without `--text`, with their metadata; only the text is left out.

#### Scenario: A subagent resumed

- **GIVEN** a session delegated twice to the same child
- **WHEN** `events` runs
- **THEN** the first subagent row has `resume` false and the second has `resume` true

#### Scenario: A compaction after a large prompt

- **GIVEN** a request whose prompt was 2,000 tokens, then a compaction in the same session
- **WHEN** `events` runs
- **THEN** the compaction row has `promptBefore` 2000

### Requirement: Check kind, repeat and unchanged tree `events.check-kind`

A shell call's `checkKind` SHALL come from the commands that run, read as the shell reads them:
quoted text is data (a newline or `&&` inside quotes names nothing), a backslash-newline joins two
lines, and every heredoc body is data and names no check. A subshell `( … )` and a `$( … )`
substitution are commands. A checker program run directly (`tsc`, `oxlint`, `prettier`, `vitest`,
`playwright`) names its kind, whatever its path (`./node_modules/.bin/tsc` is `tsc`). A runner
(`pnpm`, `npm`, `yarn`, `bun`, `bunx`, `npx`, `cargo`, `go`, `make`, `uv`, `poetry`, `just`, `mise`)
names the kind of its first subcommand or script after its own flags. A flag's value is never a
task: `mise -C test run build` is `build`, and `pnpm --filter test typecheck` is `typecheck`. `run`,
`run-script`, `r`, `exec`, `x` and `dlx` take the next word as the script or program. A suffixed
script names its check in either part (`lint:boards`, `specs:lint`, `check:owners`). A package
command (`install`, `i`, `add`, `remove`, `rm`, `update`, `search`, `info`, `view`, and similar) is
not a run: `pnpm add -D vitest` has `checkKind` null. A wrapper such as `timeout 600`, `timeout
--signal KILL 600`, `nice`, `time`, `env` or `nohup` is skipped, so the program it runs is judged; a
`command -v` probe is not a check. A word that is a flag or a path never counts, and `test -f x`,
`grep test x`, `git status --check` and `which tsc` have `checkKind` null. Words set before the
program (`CI=1 pnpm test`) are skipped. Each command is judged in order, and the first that runs a
check decides. A check row's `group` names the command that runs it, so `sed -n 1p a && pnpm test`
is grouped as `pnpm test`. A check's key is its program and arguments, prefixed `cd <dir> && ` when
a `cd` in the same call set the directory, so the same check run from another directory is another
check. The shell tool's `workdir` is the directory a call starts in, so it sets the key the same way:
`pnpm test` with `workdir` `/w` has the key `cd /w && pnpm test`. The same command in two workdirs is
two checks, and a `cd` in the command moves on from the workdir.

Grouping and kinds read option values, not as commands. `timeout --signal KILL 600 pnpm test` is
`pnpm test`, and `flock <lockfile> cargo build` is `cargo build`, since the lock file is a word of its
own. `mise run -C sub test` is `mise run test`: `-C`, `--cd`, `-E`, `--env`, `-j`, `--jobs`, `-P` and
`--profile` take their value. A `--` ends a runner's own words, so `npm run render -- lint` is not a
lint: `lint` is an argument to `render`. `exec` and `x` are the exception, since their words after `--`
are the program they run.

Within a session, a shell call is a `repeat` when the same masked command ran earlier in that
session. A check is `unchangedTree` when an earlier run of the same check (the same key,
as `events.check-kind` keys it) ran in the same tree and no successful `edit`, `write` or
`patch` came from any session of that tree between the two. The first run of a check is not
unchanged. These are judged from the command text and the order of calls, not from the git tree, so
a change made by a shell command (such as `git checkout`) is not seen. Those rows are marked with
`null` where they do not apply.

#### Scenario: A rerun with no edit between

- **GIVEN** `pnpm typecheck` ran, then `pnpm typecheck` ran again with no edit between
- **WHEN** `events` runs
- **THEN** the second row has `repeat` true and `unchangedTree` true

#### Scenario: A child's edit counts

- **GIVEN** a subagent edits a file between two checks its parent runs
- **WHEN** `events` runs
- **THEN** the second check has `unchangedTree` false

#### Scenario: A test probe is not a check

- **GIVEN** a shell call `test -f src/a.ts`
- **WHEN** `events` runs
- **THEN** its `checkKind` is null

### Requirement: Tool result size and spilled results `events.tool-result-size`

A tool row SHALL give `resultChars`, the characters of its result text, and `spilled`, true when
the result starts with the header of a saved shell output (`[output spilled:`, written by the
tool-budget plugin). A spilled result's `resultChars` is the header and the shown tail, which is
what the model read. Result sizes are characters, not tokens: the token estimate is a ratio the
reader chooses, so a comparison of two groups of results SHOULD use characters.

#### Scenario: A saved shell output

- **GIVEN** a shell call whose result begins with `[output spilled:`
- **WHEN** `events` runs
- **THEN** its row has `spilled` true and `resultChars` equal to the length of that result

### Requirement: Edits name their kind and size `events.edits`

An `edit`, `write` or `patch` call SHALL have `kind` `doc` when its file is Markdown, text,
reStructuredText or AsciiDoc (by extension), and `code` otherwise. `changedLines` SHALL be the added
plus deleted lines OpenCode reports in the call's metadata. Without that metadata, it SHALL be the
lines an `edit` replaced and wrote (old plus new), the lines a `write` wrote, or, for a `patch`, the
added plus deleted lines of its `files` list. A line count is the number of newline-separated pieces
of the text; an empty text has 0.

#### Scenario: A patch to a doc

- **GIVEN** a `patch` whose metadata lists one `.md` file with 2 added and 1 deleted line
- **WHEN** `events` runs
- **THEN** the edit row has `kind` `doc`, `changedLines` 3 and `tool` `patch`

### Requirement: Text is off by default `events.text`

By default `events` SHALL print no message text, command, input, path or error text. The shell
group, the tool name, the message metadata and the rows of user and assistant messages are printed.
`--text` SHALL add text: the input of a tool (`input`, a command, path or pattern), the path of an
edit (`path`), the error of a failed call (`error`), and the text of user messages (`text`) and of
final assistant replies. Each shown text SHALL be clipped to 300 characters with an ellipsis.
`chars` SHALL be the true length of the message text, and `inputChars` the true length of a tool
input, whether or not the shown text was clipped. `--full-text` SHALL show each text whole, with no
cap, and implies `--text`. The header states the mode.

Every text is masked before it is printed, by the one redactor the tool-call tab uses
(`src/model/tools/redact.ts`). A text row never holds a value the masking does not cover. The reader
reads a whole text under `--full-text`, so a secret is never cut in half there; under `--text` the
reader cuts the text at a generous limit before masking, so a secret straddling that limit can show
partly.

#### Scenario: A secret in a message

- **GIVEN** a user message holding `token=` followed by a value
- **WHEN** `events --text` runs
- **THEN** the value is printed as `***`

#### Scenario: A long command

- **GIVEN** a command of 405 characters
- **WHEN** `events --text` runs
- **THEN** the input is 301 characters, `inputChars` is 405, and `events --full-text` prints all 405

#### Scenario: A failure with a long error

- **GIVEN** a failed call whose error is 400 characters
- **WHEN** `events --full-text` runs
- **THEN** the error is printed whole, and `events --text` clips it to 301 characters

### Requirement: Filters `events.filters`

`--session ID` SHALL keep only the session tree that holds the session; an unknown ID exits 2.
`--type LIST` SHALL keep only the listed event types, comma-separated from `request`, `tool`,
`edit`, `subagent`, `compaction`, `user` and `assistant`; an unknown name exits 2. `--agent NAME`
SHALL keep only rows of that agent. The period flags are those of the store reports (`--last`,
`--this-week`, `--from` with `--to`, `--all`, `--tz`), and `--no-sync` reads the store as it is.
Rows are in time order within each batch of trees, oldest first. Batches of ten trees are printed in
the order the trees were found, so the whole output is not one time-ordered list.

#### Scenario: One tree, two types

- **GIVEN** a tree with requests and tool calls
- **WHEN** `events --session <id> --type tool` runs
- **THEN** only tool rows of that tree appear

### Requirement: Temp directories `events.temp`

Sessions in system temp directories are left out unless `--include-temp` is given, as
`usage.cli-temp-directories` describes; the header counts them. A session named with `--session` is
read with its whole tree, even when it runs in a temp directory: naming it is the request for it.

### Requirement: Forks and copies `events.forks`

A fork's messages dated before the fork began are copies of its parent's. They SHALL NOT appear as
the fork's own user or assistant rows, and they SHALL NOT count as its tool calls or requests.

### Requirement: Readers follow the types asked for `events.readers`

Tool calls are read only when a `tool`, `edit` or `subagent` row is asked for, because edits and
checks depend on them. Texts are read only when a `user` or `assistant` row is asked for. With text
off, a text is read empty, so its row still carries its metadata.

### Requirement: Live reads, never stored `events.live`

Tool calls and text SHALL be read from OpenCode's database when the command runs, and the store
SHALL NOT hold them. Figures (requests, compactions, sessions, temp status) come from the store
after the usual refresh, unless `--no-sync` is given.

### Requirement: Rows print as they are built `events.streaming`

The header is printed first, then each batch of ten session trees as it is built. A run holds one
batch in memory, not the whole period. A refused request (an unknown `--session`, a bad flag) prints
nothing. A read error after the header leaves a partial stream and exits 1, so a reader must check
the exit code before it trusts the rows.

## Limits

- The check kinds and the edit tools are a short list (`edit` and `write`). A check run by a
  command outside the list, or an edit made through a shell command, is not seen.
- `promptBefore` uses the requests of the period; a compaction whose previous request fell before
  the period has `null`.
- Subagent resumes are detected from the child session ID of earlier calls in the same period.
