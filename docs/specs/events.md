# CLI events

## Purpose

`usage-explorer events` lists what happened in the session trees of a period, one event per
line, so a person or an agent can answer "why was this slow, expensive or repeated" from the
command alone, without a SQL query. It sits beside `usage`, `sessions`, `session` and `drivers`,
which summarise; `events` gives the rows they add up. With `--turns` it gives one row per user message,
with that turn's time split into model, check and other tool time, so models can be compared at one
effort. The store holds figures only. Tool calls and
text are read live from OpenCode's database on each run, masked, and never copied into the store.
Related: `standalone.md` (store reports and the timeline), `drivers.md` (what fills prompts and the
tool-time block), `cache.md` (the store), `compare.md`.

## Requirements

### Requirement: Versioned JSON lines `events.lines`

`events` SHALL write UTF-8 text with one JSON object per line and a newline after each. The first
line is a header with `type` `"header"`, `schemaVersion` `1`, `mode` (`events`, or `turns` with
`--turns`), `period` (`from`, `to`, `timeZone`, `kind`), `syncedAt` (ISO 8601 or null), `text` (`off`,
`clipped` or `full`), `includeTemp`, `excluded` (`temporaryDirectory`) and `filter` (`session`,
`types`, `agent`, `model`, `variant` and `changed`, each null when not given). Every other line is one
event row, or with `--turns` one turn row (see `events.turns`). The command takes no `--json` flag: its
output is always lines. Parsing one line never needs the next one. The command SHALL NOT print a line
that is not an object.

#### Scenario: The header comes first

- **GIVEN** a period with events
- **WHEN** `events` runs
- **THEN** the first line is the header with `schemaVersion` 1, and every later line is a row

### Requirement: Rows and their place in the tree `events.rows`

Every row SHALL carry `type`, `session`, `root`, `parent` (null for a root), `depth` (0 for a
root, one more for each step down), `agent`, `at` (ISO 8601) and `requestId`, the ID of the
assistant or user message it belongs to. A row's other fields depend on its type:

- `request`: `model` (`provider/model`), `tokens` (`input`, `output`, `reasoning`, `cacheRead`,
  `cacheWrite`), `recordedUsd`, `finish`, and the effort and timing of `events.request-timing`. A
  usable request only.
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

### Requirement: Effort and timing of a request `events.request-timing`

A `request` row SHALL carry `variant`, the effort OpenCode recorded on its message (for example
`high` or `default`), or null when none was recorded. It SHALL carry its timing in ms:

- `durationMs`: from when the message was created to when it completed. OpenCode writes a request's
  own tool calls inside that window, so the duration includes them. Null when no completion was
  recorded or the window is not positive.
- `firstTokenMs`: from creation to the first token. Null when OpenCode recorded no first token.
- `toolMs`: the run time of the request's own tool calls, counted once where they overlap. A subagent
  call and a question count here too: a child's work is its own requests, and a question is a wait.
  Null when `durationMs` is null.
- `modelMs`: `durationMs` minus the part `toolMs` covers. It is the part of the window that no tool
  call of the message covers. It includes the wait before the first token, the streamed text and the
  reasoning, which cannot be told apart, and any gap. Null when `durationMs` is null.

#### Scenario: A request with a test run

- **GIVEN** a request of 9 s whose test call ran 3 s, with its first token 0.5 s in
- **WHEN** `events --type request` runs
- **THEN** the row has `durationMs` 9000, `firstTokenMs` 500, `toolMs` 3000 and `modelMs` 6000

#### Scenario: No effort recorded

- **GIVEN** a request whose message recorded no model effort
- **WHEN** `events` runs
- **THEN** its `variant` is null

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

### Requirement: One row per user message `events.turns`

`events --turns` SHALL print one `turn` row per user message in place of the event rows, including a
user message whose reply failed without tokens (that row has no work). A turn runs from its start to
the next start in the same session. A user message SHALL start a turn, also one sent while a run is
going (a steering message), which splits that run. OpenCode records no link from an assistant message
to its user message, so a message belongs to the last start before it, in the session's own order.
Work before a session's first start is a turn with `requestId` null.

A child session's work (requests, tool calls and compactions) belongs to the turn of the subagent call
that started it, at any depth. When a child was started more than once (a resume), each piece of its
work goes to the latest call at or before the piece's own time; before its first call, the first call.
A child whose work falls in a turn that is not listed (see `events.turn-period`) is not listed either.

The turn's primary `model` and `variant` come from the root session's own usable requests only; child
requests are not chosen as primary but still count in `models`, `requests` and `childSessions`. A
counted request with no tokens or no named model is not usable: it is no request for counts or model
choice, but its run still counts as work for timing (`events.turn-time`). The same stale-request and
stale-call filters as the session reports apply to every request and call, so one that the session
reports leave out counts for nothing here either.

A turn row carries `type` `turn`, `session` and `root` (the root session of the tree), `parent` null,
`depth` 0, `agent` null, `at` (when the turn's work starts, or its start message when it has no work), `requestId` (the user
message ID, or null), `model` and `variant` (the primary pair: the model and effort of the most
requests, or null when there is no request), `models` (each `{model, variant, requests}` the turn
used, most requests first), `requests` (usable requests, child work included), `childSessions` (the
child sessions with work in the turn), `checks` (shell calls that run a check), `edits` (successful
edit, write and patch calls, child work included), `filesChanged` (true when `edits` is above 0), and
the time of `events.turn-time`.

#### Scenario: A turn that starts a child

- **GIVEN** a user message, a root request that starts a child session, and the child's request
- **WHEN** `events --turns` runs
- **THEN** one turn row names the user message, has `childSessions` 1, and counts the child's request
  in `requests`

### Requirement: A turn is listed by its prompt `events.turn-period`

A turn SHALL be listed when its prompt (its start message) falls inside the period, with `from` and `to`
both included. A turn whose prompt falls before the period SHALL NOT be listed, even when its work runs
into the period. A listed turn SHALL count all of its work, including work after the period's end,
so no turn's work is clipped at a boundary. The trees and calls are read up to the end of time for this,
so a prompt near `to` whose reply starts after it is still found.

A row with `requestId` null (an automation notice after idle, or work before a session's first prompt)
SHALL be listed by its start message in the same way.

#### Scenario: A turn that straddles the period's end

- **GIVEN** a prompt 1 s before the period's last moment, and a request that runs 30 s past it
- **WHEN** `events --turns --to <that day>` runs
- **THEN** the turn is listed with `wallMs` 30000

#### Scenario: A turn that started before the period

- **GIVEN** a prompt just before the period's first moment, and a reply that runs into the period
- **WHEN** `events --turns --from <that day>` runs
- **THEN** that turn is not listed

### Requirement: Turn time splits the wall time `events.turn-time`

Each turn row SHALL split its wall time into `modelMs`, `checkMs`, `otherToolMs`, `waitingUserMs` and
`idleMs`, and these SHALL add up to `wallMs`. `wallMs` runs from the turn's first work to its last
end, which may fall after the period's end (`events.turn-period`). Busy time is the union of its requests, compactions and finished tool calls,
with questions left out. Model time is generation: each session's request windows minus that session's
own tool calls, unioned over the turn's sessions. So a tool call in one session does not take time from
a parallel child that is still generating. `checkMs` is busy time in check calls that no session is
generating through, and `otherToolMs` is the rest of busy time outside generation. `waitingUserMs` is
the time a question holds the turn, outside busy time, and `idleMs` is the wall time that is neither
busy nor waiting. Work is counted once where it overlaps, so parallel calls and a child running beside
its parent add no double time. A subagent call is not a tool call here: the child's own requests carry
that time as model time, and any wait the parent spends outside its children counts as other tool time.

#### Scenario: A turn that asks a question

- **GIVEN** a turn whose request ran 1 s, and then a question held the turn for 5 s more
- **WHEN** `events --turns` runs
- **THEN** the row has `wallMs` 6000, `modelMs` 1000, `waitingUserMs` 5000 and `idleMs` 0

### Requirement: Overlapping calls count once `events.turn-parallel`

Two tool calls that overlap SHALL count their shared time once. The check takes its own time, and
the other call takes the part of its time not covered by the check.

#### Scenario: Two overlapping shell calls

- **GIVEN** a check that ran 3 s and a shell call that ran 3 s, overlapping by 2.5 s
- **WHEN** `events --turns` runs
- **THEN** the turn's `checkMs` is 3000, `otherToolMs` is 500 and `modelMs` is 1500

### Requirement: A fork's copies start no turn `events.turn-forks`

A fork's messages dated before the fork began are copies of its parent's. They SHALL NOT start a turn
or count as the fork's requests, as `events.forks` leaves them out of the event rows.

### Requirement: Turn starts `events.turn-starts`

A user message SHALL start a turn. An automation or unlabelled `synthetic` notice SHALL start a turn only
when it arrives after the session's idle marker, with `requestId` null; it then joins the turn that
follows. A subagent notice SHALL NOT start a turn: it joins the turn it arrives in. A `system` notice
SHALL NOT start a turn.

#### Scenario: Notices after the session went idle

- **GIVEN** a user message, an idle marker, then a subagent notice and then an automation notice, each
  followed by a request
- **WHEN** `events --turns` runs
- **THEN** the subagent notice adds no row, and the automation notice starts a row with `requestId` null

### Requirement: Parallel children keep their generation `events.turn-parallel-models`

A child's test SHALL NOT take model time from a parallel child that is generating in the same turn. The
turn's `modelMs` SHALL count each moment of generation once, across all its sessions, and `otherToolMs`
SHALL hold the parent's wait that no child request covers.

### Requirement: Turn filters `events.turn-filters`

`--changed` SHALL keep only turns with `filesChanged` true. `--model` (`provider/model`) and
`--variant` SHALL keep only turns whose primary `model` and `variant` match. The period, `--session`
and `--no-sync` apply as they do to event rows. A turn's `edits` and `filesChanged` SHALL NOT count
writes to a temp directory or to a `scratch/` folder. `--changed` sees only edit, write and patch
calls; a file changed by a shell command is not seen.

### Requirement: Filters that match nothing `events.turn-filters-empty`

A turn filter that matches no turn SHALL print no turn row and SHALL print a note on stderr saying no
turn matched. It SHALL NOT exit with an error.

### Requirement: Turn flags are checked `events.turn-args`

`--turns` SHALL NOT be combined with `--type`, `--agent`, `--text` or `--full-text`; each exits 2. The
flags `--model`, `--variant` and `--changed` SHALL need `--turns`, since they only filter turns; without
it they exit 2. `--model` SHALL be `provider/model`; a value without a `/` exits 2 rather than matching
nothing.

### Requirement: Readers follow the types asked for `events.readers`

Tool calls are read when a `tool`, `edit`, `subagent` or `request` row is asked for, and for
`--turns`, because edits, checks and request timing depend on them. Messages (their type, order,
time and first-token time, never their text) are read for `request` rows and for `--turns`. Texts are
read only when a `user` or `assistant` row is asked for. With text off, a text is read empty, so its
row still carries its metadata.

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
- `modelMs` is not thinking alone: the reasoning, the streamed text, the wait for the network and the
  wait for the first token are one figure. `firstTokenMs` separates only the wait before the first
  token, and it is null for a request that OpenCode wrote without one.
- Turns link messages by their order in each session, because OpenCode records no link from a reply
  to its prompt. A turn is listed by its prompt's time, so a turn that starts before the period is not
  listed, and a turn that starts inside it keeps all its work, even after the period's end. Its `at`
  is its first work, not the prompt.
- A turn's primary model and effort are those of its most requests in the root session only. Child
  requests never choose them. Every pair the turn used, the primary one included, is in `models`.
- Filtering on the primary pair compares turns by their root session's model. Turns whose work
  ran mostly in children are judged by the root model, so read `models` for the full mix.
- Between a turn's own calls, busy time counts as model time, as in the session reports. Within a
  session, a gap with no call and no request is idle, not model time.
- Fan-out turns: model time counts each moment once across sessions. When children generate at the
  same time, `modelMs` is lower than the sum of their request times, and it never exceeds `wallMs`.
- A subagent call that is not covered by any child's request is other tool time.
