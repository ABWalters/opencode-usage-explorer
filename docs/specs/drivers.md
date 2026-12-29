# CLI usage drivers Specification

## Purpose

`usage-explorer drivers` shows what drives token use for a set of requests: what fills each prompt,
what wakes a session, why the cache was missed, and which tools and skills cost context.

## Requirements

### Requirement: Scope `drivers.cli-scope`

The command SHALL count the requests of the period (`--last`, `--this-week`, `--from`/`--to`, any
length). `--agent` keeps one agent's requests, `--roots` keeps sessions with no parent, and
`--exclude-directory` leaves out sessions whose directory starts with the given text. It SHALL also
show every agent's totals for the period, root and child sessions apart. It reads OpenCode's
database live, read-only, and writes nothing.

#### Scenario: Root sessions of one agent

- **GIVEN** an agent with a root session and a child session in the period
- **WHEN** `drivers --agent <name> --roots` runs
- **THEN** only the root session's requests are counted

### Requirement: Prices `drivers.cli-prices`

`--prices` SHALL take a JSON file mapping `provider/model` to `input`, `cacheRead`, `cacheWrite`
and `output` in USD per million tokens, with an optional `above` block for longer prompts. Costs
are list-price estimates. A request of a model with no price SHALL be counted as unpriced, not as
free. A file that does not match SHALL fail with exit code 2. The command makes no network call.

### Requirement: Prompt sources `drivers.cli-sources`

Each prompt and its cost SHALL be split over sources that add up to the whole: the starting context
(the session's first prompt, measured), everything added since (estimated from its characters,
kept until a compaction), and `unattributed`. Estimates larger than a prompt SHALL be scaled down.
The report SHALL state the median ratio of estimated to measured tokens.

Each estimated text part SHALL be priced at its session's provider ratio, the same ratio `context`
uses (`prompt-estimate.ts`). A tool input also adds a fixed per-call allowance. A tool result is
priced by its characters at that provider ratio, not at the tool-result ratio of `tool-calls`.

#### Scenario: The same message in two providers

- **GIVEN** two sessions with the same 4,000-character user message, one on OpenAI and one on Anthropic
- **WHEN** the report is built
- **THEN** the OpenAI message is estimated at 0.25 tokens per character and the Anthropic one at 0.41

#### Scenario: A tool result is read again

- **GIVEN** a tool result followed by two requests and then a compaction
- **WHEN** the report is built
- **THEN** its tokens are counted in those two prompts and in none after the compaction

### Requirement: Wake-ups and misses `drivers.cli-wakes`

A turn SHALL start at each user or synthetic message and be named by its `metadata.source`, or the
`[tag]` it starts with. A turn with no tool call is quiet. Cache misses SHALL follow the rule of
`cache` (see [`cache.md`](cache.md)), grouped by reason, gap and the turn's wake.

### Requirement: Content in output `drivers.cli-no-content`

Output SHALL hold no message text, titles, paths or tool input, except the masked shell commands
of `--tool-time` (see that requirement). It names tools, the first binary of a shell command, the
first tool an `execute` call makes, skill ids, models, agents and session ids. The content rule is
the one in [`events.md`](events.md): content is shown on request, masked, read live, and never
stored.

### Requirement: Tool time `drivers.cli-tool-time`

With `--tool-time`, the command SHALL add the run time of the period's tool calls, for the
same sessions as the rest of the report (the same scope flags apply). It SHALL show, in
text and under `toolTime` in JSON: the calls and their total run time; run time and longest
call per tool, largest first; the slowest calls, each with its session ID, start time,
tool, run time and status; and repeated shell commands (two or more calls with the same
label). A shell call SHALL show its whole command, as the reader masked it: secrets replaced
with `***` and the label cut at 300 characters. A line break SHALL show as `\n`, so each row
stays on one line. A repeated command SHALL be grouped by a prefix of an HMAC-SHA256 of its
label, keyed with a random key the CLI keeps in the store folder (created on first use, mode
0600). Two calls with the same label count as one command; the hash is a grouping key, not a
display. Subagent calls are left out, since their run time is the
child's own work. A question call's run time is reported as `questionMs` (a wait for the user),
not as tool time. An unfinished call has no completion time: it is counted with status
`unfinished` and a null run time, and it adds to `unfinished`. `--agent` keeps only the calls
whose message's agent is that agent. A request's duration already includes its tool time, and
parallel calls each add their own run time, so tool run time can exceed the wall-clock time of
the period. The flag reads OpenCode's database live, as the rest of the command does.
It cannot be combined with `--vs` or `--split`, which compare periods, and it exits 2 when
given with either.

#### Scenario: A fork's inherited call

- **GIVEN** a forked session whose copy of its parent's shell call is dated before the fork began
- **WHEN** `drivers --tool-time` runs
- **THEN** that copy is not counted

#### Scenario: A command repeated

- **GIVEN** the same shell command ran twice in the period
- **WHEN** `drivers --tool-time` runs
- **THEN** the repeated list has one row for it, with the whole masked command, call count, total
  run time and hash

#### Scenario: A secret in a command

- **GIVEN** a shell call whose label holds a token in a flag, a URL credential or an env value
- **WHEN** `drivers --tool-time` runs
- **THEN** the secret appears only as `***`, and a line break in the command appears as `\n`

### Requirement: Scope and unknown cost `drivers.cli-scope`

Sessions in system temp directories (`/tmp`, `/var/tmp` and the OS temp folder) are left out, as
`context` leaves them out, so both commands count the same sessions. `--include-temp` counts them.
The JSON reports the count under `excluded.temporaryDirectory`, and the text says it. The agent
totals still cover every session in the period.

Without `--prices`, every USD figure is unknown. The text shows a dash for each USD figure, not
`$0.00`. The JSON keeps its numbers.

### Requirement: Split `drivers.cli-split`

`--split <date and time>` SHALL also report the requests before and from that time. It compares two
parts of one period. `--vs` (see [`compare.md`](compare.md)) compares two periods, and the two may
be given together.
