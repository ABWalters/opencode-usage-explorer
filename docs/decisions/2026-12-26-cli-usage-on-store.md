# The CLI's usage reads come from the store at any range

2026-12-26 · amends [The CLI keeps a disposable store; the plugin stays live-only](2026-12-26-cli-disposable-store.md) · specs [docs/specs/standalone.md](../specs/standalone.md), [docs/specs/cache.md](../specs/cache.md)

## Decision

- `usage` answers from the CLI store for any period, `--all` included. The 30-day
  limit for `usage` ends. The plugin and the dashboard keep it.
- `usage --by` gains `tree`, `project`, `day`, `week` and `month`. A tree group is a
  session tree: the root and its subagents. `cache --by session` stays per session. A week is keyed by its
  Monday. Day, week and month use the `--tz` zone.
- New commands: `sessions [--sort cost|tokens|resent]`, which lists session trees,
  and `session <id>`, which shows the tree that holds one session.
- The store keeps each session's project path, taken from OpenCode's project
  worktree. Titles stay live. This adds a column, so the store layout becomes
  version 2 and existing stores rebuild once.
- `usage --api-pricing` stays a live read of OpenCode's database over the same
  period. Its prices depend on the credential route, which the store does not keep.
- `usage --json` keeps every version 1 field. It adds `syncedAt`. JSON groups stay
  complete; only text output is cut by `--limit`, so `--limit` with `--json` is an
  argument error. `--no-sync` with `--api-pricing` is also an argument error.
- `usage` now needs a writable cache folder (`$XDG_CACHE_HOME/usage-explorer/`) and the
  extra schema above. A period that starts before 1970 is an argument error.
- `session <id>` lists the whole tree by default, siblings in creation order then ID
  order. `--limit` keeps the root and the requested session and marks the output as cut.
- Agents still use commands only. There is still no SQL command and no view.

## Why

- Agents ask long-range questions about usage. The plugin's live read caps them at
  30 days, and the store answers from its own rows.
- The store already holds every counted request, so `usage` on the store uses the
  same counting rule as the plugin's live read. The 30-day totals are checked
  against that read in the tests.
- A session tree is the unit the plugin shows and the unit a person means by "a
  session". Grouping by root keeps a subagent's cost with the session that started it.
- The project path lets an agent group by project without reading the session
  table. It is a path, not prose, so the store's privacy rule still holds.

## Alternatives

- **Keep the 30-day cap on `usage`.** Rejected. It was the reason agents went to
  raw data for long questions.
- **Store the API-price route.** Rejected for now. It would need credential data in
  the store. The live read covers any range, so `--api-pricing` stays correct, just
  slower on long ranges.
- **Sort time groups by date.** Rejected. Version 1 sorts every grouping by tokens,
  and one rule is easier to read. A later `--sort` can change it.

## Trade-off

- The store grows with the history. Its size is measured on the owner's database
  in the PR.
- `--api-pricing` over a long range still reads OpenCode's database live, so it is
  slower than the other `usage` answers.
- A session with no usage in the chosen period is listed with zeros, so that a
  tree's shape stays visible.
