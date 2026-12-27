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

#### Scenario: A tool result is read again

- **GIVEN** a tool result followed by two requests and then a compaction
- **WHEN** the report is built
- **THEN** its tokens are counted in those two prompts and in none after the compaction

### Requirement: Wake-ups and misses `drivers.cli-wakes`

A turn SHALL start at each user or synthetic message and be named by its `metadata.source`, or the
`[tag]` it starts with. A turn with no tool call is quiet. Cache misses SHALL follow the rule of
`cache` (see [`cache.md`](cache.md)), grouped by reason, gap and the turn's wake.

### Requirement: No content in output `drivers.cli-no-content`

Output SHALL hold no message text, titles, paths or tool input. It names tools, the first binary of
a shell command, the first tool an `execute` call makes, skill ids, models, agents and session ids.

### Requirement: Split `drivers.cli-split`

`--split <date and time>` SHALL also report the requests before and from that time. It compares two
parts of one period. `--vs` (see [`compare.md`](compare.md)) compares two periods, and the two may
be given together.
