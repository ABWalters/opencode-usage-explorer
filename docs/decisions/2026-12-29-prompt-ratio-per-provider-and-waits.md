# Prompt ratios per provider, waits inside busy time, and API prices per row

2026-12-29 · refines [Usage matches OpenCode stats](2026-12-16-usage-matches-opencode-stats.md) for the `context` and `session` reports · spec [docs/specs/context.md](../specs/context.md), [docs/specs/standalone.md](../specs/standalone.md)

## Decision

- `context` estimates prompt parts with a ratio per provider. Providers with a measured ratio use it.
  Other providers use the default, 0.41. `--ratio` still overrides every provider. The report states
  the ratio each provider used.
- `session` reports the time its shell calls spent waiting: sleep, watch and poll calls are
  `waitingMs`, and calls that mix waiting with work or hold a lock are `mixedWaitMs`, an upper bound.
  Both sit inside busy time. They are never added to the wall.
- `session --api-pricing` prices each agent-and-model row, with `--price-as` and partial marking. It
  does not price each child session.

## Why

- The 0.41 ratio comes from tool results. On prompt text it over-counts for some providers, so their
  skill and instruction shares were too high. Measured per provider, the ratio fits the prompt text.
- A sleep is a wait for CI or a poll, but the tool time counted it as work. Busy time could not tell the
  two apart. Splitting the waiting out of busy time shows how much of the busy time was waiting. A call
  that mixes waiting with work cannot be split from the call alone, so the report gives an upper bound
  and says so.
- The per-row estimates use the same estimate as the tree total, so the rows add up to it. A child
  session has no estimate scope of its own: a subtree scope would count its children again.

## Alternatives

- One ratio fitted across all providers. It fits no provider well.
- Estimating waits from the time between requests. That mixes waiting with model time, which the wall
  split already counts.
- Per-child prices. Each child needs a subtree estimate, which counts its own children again, so the
  figures would not add up.
