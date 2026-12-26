# CLI store and cache health (phase 1)

## At a glance

### What

Give the CLI a disposable store of requests, notices and sessions, built from
OpenCode's database, and add `usage-explorer cache` (cache health over any
period) and `usage-explorer sync` (refresh, rebuild, and check against live
reads).

### Why now

Cache health over long periods needs more history than the plugin's 30-day live
reads can serve cheaply. Agents need the answer through a stable command, not
through a database they can read.

### Key choice

One rule, written once, as a pure function in the shared core. The store saves
its results as plain columns, and the queries only add them up. The plugin keeps
its live reads and gains nothing here.

Impact: `medium: new CLI commands and a new store under the user's cache folder`

## Scope

In: the store and its refresh, the cache-miss rule and its reports, the `cache`
and `sync` commands, the spec, the decision record, documentation and tests.

Out: tool calls in the store, `usage` on the store, `sessions`, `session`,
`tools`, `compare`, list prices, any SQL or schema command or view, any plugin
change, the dashboard, and other agents.

## Decisions taken

- No SQL surface. Agents use commands only; store tables are private.
- A deleted OpenCode session is deleted from the store.
- The plugin stays live-only, capped at 30 days, with no store.
- `serve` gets no new features.
- The new cache-miss rule replaces the session-analysis skill's rule.
- Only OpenCode is read.

## Steps

- [x] Store under `$XDG_CACHE_HOME/usage-explorer/`, one file per source
      database, user-only permissions, with layout and rules versions. A mismatch
      rebuilds it.
- [x] Refresh by fingerprint per session. Changed sessions are read in full, in
      one transaction. Removed sessions are deleted. Forks and compaction are
      handled. Two processes can write at once, one at a time.
- [x] Cache-miss rule as a pure function in the shared core. Its reasons and
      triggers follow the spec's order.
- [x] `cache` with any period, `--all`, `--by`, `--tz`, `--database`, `--json`,
      `--no-sync` and a row limit with a truncation notice.
- [x] `sync` with `--check` (store against the plugin's live usage read and a
      fresh build) and `--rebuild`.
- [x] Spec `docs/specs/cache.md`, decision record, README.
- [x] Behaviour tests for each reason and trigger, the edge cases, refresh,
      deletes, forks, versions, damage, concurrency, and store-versus-live parity.

## Verification

- Behaviour tests, including parity between the store and the plugin's read.
- `sync --check` on the owner's real database, read-only, before the PR.
- Lint and format on the changed files. The repo's dead-code gate and its
  Actions workflow were failing before this change; this change adds no new
  findings.

## Not in this phase

- Phase 2 (`usage` and `sessions` on the store), phase 3 (tools, comparison,
  list prices) and phase 4 (the skill switch).
- The plugin's session cache details.
