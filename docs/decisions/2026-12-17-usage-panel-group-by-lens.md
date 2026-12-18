# One group-by panel replaces the Totals and Sessions views

2026-12-17 · amends [Every read is live and covers at most 30 days](2026-12-16-live-reads-capped-at-30-days.md) · amended by [Group by is Model or Session, and agents live in the Model view](2026-12-17-model-session-views.md) · specs [docs/specs/group-by.md](../specs/group-by.md), [totals.md](../specs/totals.md), [session-detail.md](../specs/session-detail.md) · design [docs/design/usage-views/](../design/usage-views/README.md)

## Decision

- The panel has one view with a Group by control: Agent, Model or Session. The Totals/Sessions
  modes and the block field are gone. It opens grouped by Agent on Last 7 days.
- Totals read groups by model, agent and time bucket in one live query. The agent of each message
  comes from the message's own record, so totals by agent are exact.
- A subagent's usage counts under its own agent in Group by Agent. The session list shows
  top-level sessions only, with subagent cost rolled into the parent. The session detail has a By
  agent tab for the split.
- Rolling periods step back and forward by their own length, with a "Back to now" button. Every
  read stays at most 30 days.
- Clicking an agent or model row focuses it, with a "% of period" chip. Each row has a mix bar
  (Models per agent, Agents per model); the narrow layout drops the mix, Output and Cache columns.
- Loading keeps the old figures dimmed and plays the GL1 token-stack animation over the chart (CSS
  only; a still shape under reduced motion). GL2, the token odometer, is kept as a reference.

## Why

- The question people ask is "who spent this", by agent as much as by model. The agent split was
  not visible before.
- One grouped read feeds the hero, chart and both tables, so the views never disagree.
- Rolling periods that cannot step made "last week" unreachable without switching to a calendar week.

## Alternatives

Explored in a Storyboard design (`docs/design/usage-views/`): an overview with cross-filtering and
an agent × model matrix (too dense for a side pane), and a day ledger (needs reads over 30 days).
Loading ideas GL3–GL5 (bot, shimmer, relay) were slower or smaller than GL1.

## Trade-off

- The Totals response gets bigger: a model × agent × bucket grid, so its contract version changes.
- Agent per message depends on OpenCode keeping the agent in the message record.
- Messages without an agent show as "unknown".
