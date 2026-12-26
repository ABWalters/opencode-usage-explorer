# CLI usage on the store and session trees (phase 2)

## At a glance

### What

`usage` answers from the CLI store for any period, including `--all`, with groups by
model, agent, session tree, project, day, week or month. New `sessions` and `session`
commands list session trees by cost, tokens or re-sent tokens, and show one tree.

### Why now

Phase 1 gave agents cache health over all history. Usage and session questions still hit
the plugin's 30-day live reads. Agents need the same range for every question.

### Key choice

One counting rule, shared with the plugin. The store already keeps every counted request,
so `usage` sums its rows. The 30-day totals are checked against the plugin's live read.

Impact: `medium: new CLI commands, a usage cap change for the CLI, and a store layout bump`

## Scope

In: `usage` on the store (any period, `--all`, the new groupings, `--limit`, `--no-sync`),
`sessions`, `session`, the project path in the store, the specs, the decision record,
the README, tests, and a measurement on the owner's database (read-only).

Out: tool calls in the store, `tools`, `compare`, list prices, SQL or schema commands, any
plugin change, the dashboard, and other agents.

## Decisions taken

- The store gets the project path. Titles stay live.
- Session groups are trees, keyed by the root.
- `--api-pricing` stays a live read.
- JSON version 1 keeps its fields and gains `syncedAt`.
- The CLI's 30-day cap for `usage` ends. See the decision record.

## Steps

- [x] Store layout version 2, with `sessions.project` from the project worktree.
- [x] Shared grouping rules in the model: time buckets, tree roll-up and sort order.
- [x] Store queries for keyed sums, quarter-hour sums and per-session sums.
- [x] `usage` on the store, with the new groupings, `--limit` and `--no-sync`.
- [x] `sessions` and `session`.
- [x] Specs (`standalone.md`, `cache.md`), decision record, README.
- [x] Tests: groupings, time zones, `--all` and long ranges, 30-day parity with the live
      read, refresh, errors, and the session commands.
- [x] Measure the store against direct live reads on the owner's database (read-only; see the PR).

## Verification

- `pnpm check` and `pnpm test` on Node 26.15.1, pnpm 12.21.0 and Bun 1.4.5.
- The 30-day totals from `usage` equal the plugin's live read, by model and by agent.
- The measurement runs read-only against the owner's database, with a private cache
  folder. Its output stays out of the repository.

## Not in this phase

- Tool calls in the store, `tools`, `compare` and list prices (phase 3).
- The skill switch (phase 4).
- The plugin's session cache details.
