# The CLI keeps a disposable store; the plugin stays live-only

2026-12-26 · narrows [Every read is live and covers at most 30 days](2026-12-16-live-reads-capped-at-30-days.md) and [Live reads and a closed-day cache replace the rollup](2026-12-16-live-reads-closed-day-cache.md) for the plugin · spec [docs/specs/cache.md](../specs/cache.md)

## Decision

- The plugin keeps the 2026-12-16 rules: every read is live, each call covers at
  most 30 days, and nothing is stored. These rules now apply to the plugin only.
- The CLI keeps a disposable store under `$XDG_CACHE_HOME/usage-explorer/`, one
  file per source database. It is built from OpenCode's database on the first
  command and refreshed before each command, unless `--no-sync` is given.
- Any change of the store's layout or of the rules version drops the store and
  rebuilds it. There are no migrations.
- The store holds IDs, times, token counts, cost, model, agent, notice kinds,
  and the cache judgments. It holds no prompt, reply, tool input or output,
  command text or session title. Titles are read live when a command prints them.
- When OpenCode deletes a session, the store deletes it too.
- Agents query only through CLI commands. There is no SQL command, no schema
  command and no documented view. The store's tables are private and may change
  at any time.
- Phase 1 reads OpenCode only.
- Cache health uses the miss rule in the spec, which replaces the session-analysis
  skill's rule. Old and new counts are not comparable.

## Why

- Long periods need more than 30 days of history. A store kept by the CLI can
  answer them without a slow live scan on every call.
- The plugin serves a person inside OpenCode. Its answers must stay small and
  current, so it keeps no data and reads at most 30 days.
- The store is derived from OpenCode's database. If it is lost or damaged, it is
  rebuilt, so it is safe to delete. A permanent record would need migrations and
  backup, which this project does not want.
- Keeping deleted sessions would turn the store into a permanent history that
  can no longer be rebuilt from OpenCode. The owner chose to delete them.
- No SQL surface keeps the public contract small. Agents get stable commands;
  the store can change freely behind them.

## Alternatives

- **Keep the plugin's no-store rule for the CLI too.** Long-range cache questions
  would need a full live scan every time, and the plugin's 30-day cap would
  limit the CLI.
- **Document SQL views for agents.** Views and column names would become public
  commitments. Rejected for phase 1.
- **Keep deleted sessions in the store.** The store would become a permanent
  record that OpenCode cannot rebuild. Rejected.
- **Use the skill's Python scratch store.** It keeps tool-call text, which this
  store must not hold, and it duplicates the counting rules.

## Trade-off

- Deleted history is gone from the store. A rebuild does not bring it back.
- An edit that changes no message update time is not seen by an incremental
  refresh. `sync --rebuild` fixes it.
- The store takes disk space in the user's cache folder. Phase 1 does not cap
  it. Deleting the folder is always safe.
- The plugin and the CLI now follow different storage rules. The spec names the
  rule for each, so a reader knows which one applies.
