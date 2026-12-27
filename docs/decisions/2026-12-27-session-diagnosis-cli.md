# The CLI explains one session tree: timeline, tool time, unpriced and compactions

2026-12-27 · specs [docs/specs/standalone.md](../specs/standalone.md), [docs/specs/drivers.md](../specs/drivers.md)

## Decision

- `session <id> --timeline` lists one tree's requests, tool calls, user waits, subagent
  results and compactions in time order. It prints no message text, tool input or command
  text. It is a flag on `session`, not a new command.
- `session <id>` adds per member: agent, models, start, end, tool run time, compactions,
  and unpriced requests. Totals add `unpriced` and `toolMs`.
- `drivers --tool-time` adds tool run time: per tool, slowest calls, and repeated shell
  commands by hash. It is a flag, because `drivers` already names the token-drivers report.
  It cannot be combined with `--vs` or `--split`.
- A request is unpriced when it is usable, has tokens and has a recorded cost of 0. It is
  counted in `usage`, `sessions` and `session`. Its $0 is not read as free.
- A compaction is a `compaction` message. Its own recorded cost and tokens are reported as
  a `compaction` block, outside the usage totals, as the usage spec already requires.
- Tool run time leaves out subagent calls. Their run time is the child's own work, which
  the child's calls already count.
- A command is named only by a keyed HMAC-SHA256 prefix (12 hex characters) of its masked, clipped
  label. Only `shell` and `bash` calls are grouped as commands.
- The command-hash key is a random 32-byte file in the store folder (mode 0600), created on
  first use and never printed. Without it, a shared report would let anyone test a guessed command
  against the hashes.
- The store layout becomes version 4: requests keep their end time, events keep their end time,
  cost and tokens of compactions, and fork copies of a parent's notices are not stored as events.
  Existing stores rebuild once, as the store always does when its layout changes.
- Every JSON change is additive, and the version stays 1. In text, new columns go after the
  existing ones, so a script that reads the first columns still works.

## Why

- The timeline and the tool-time answer "why was this slow" from the data the store and the
  source already hold. Neither needs a SQL interface, and neither prints the text a person
  would not want in a shared report.
- A $0 request with tokens looks free in the totals. Counting it apart stops that reading.
- A compaction costs money but is not usage. Keeping it outside the totals keeps the usage
  totals equal to the plugin's, and still shows the cost.
- Subagent calls would double-count child time, so they are left out of tool time.

## Limits

- The comparison output of `usage --vs` does not show unpriced or compaction counts yet.
- The `drivers` text already prints a shell command's first two words in older tables
  (for example `shell: pnpm test`). That behaviour predates this change and is not changed
  here.
