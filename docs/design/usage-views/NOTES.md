# Usage Explorer · usage views by agent, model and session

Concept board for the main panel. Synthetic cast (3–16 Dec 2026, 24 sessions, agents build, plan,
explore, general; 4 fake models). Main frames are 800×900, the Desktop side pane's default width for
a wide panel; GA9 is 420 px. Serve: `dev-lease launch -- node_modules/.bin/storyboard serve --host
127.0.0.1 --port '{port}' --strictPort`. Mocks use the plugin's real CSS and components through the
`@ue` alias to the design worktree.

Data assumption: one `totals` read grouped by (model, agent, day bucket), with agent taken per
message from the DB, feeds the hero, the chart and both By agent and By model. Sessions use the
existing `sessions` read.

## Round 2 decisions (GA picked)

- **Subagents.** In By agent, subagent usage counts under its own agent (explore, general). In By
  session only root sessions are listed, and subagent cost is rolled into its root session. The
  rows name no agents (comment e3e5196f: too noisy); the session detail's first tab, "By agent",
  shows the split.
- **Rolling periods** step back and forward by their own length; "Back to now" returns to now.
- **Sessions** are "Group by: Session", not a separate tab.
- **Pill padding** (comment bdc7576b): the detail tabs used `grid-auto-columns: auto`, but the
  `.tu-seg` highlight assumes equal slots, so it sat short of "By agent" and left a gap on the
  right. They now use the plugin's own `tu-seg tu-tabs` (equal slots). The Group by and metric
  segments were checked and use equal slots too.
- **Mix columns** from MX: By agent has a "Models" bar per row, and By model has an "Agents" bar.
  The legend sits in the section head. Both drop at 420 px.
- **Loading** (comment d86558ed on LG2): the ledger was not polished, because LG was not picked.
  The comment was redirected to the GL loading ideas for GA below. GL1 is used in GA7 and GA8.

| Code | Frame | Rationale |
| --- | --- | --- |
| K0 | Totals as built | Baseline: today's panel on the plugin's own preview fake. |
| GA1 | Group by agent, 7 days | Today's layout; "Group by" replaces Totals/Sessions; the chart stacks by agent; each row has a model mix bar. |
| GA2 | Group by model, 7 days | Same table shape; each row has an agent mix bar. |
| GA3 | Group by session, one selected | Root sessions only, ranked; the chart highlights the pick; the detail opens on "By agent". |
| GA4 | Period menu open | The plugin's real `PeriodMenu` under the pill. |
| GA5 | Stepped back 7 days | Both arrows are live; "Back to now" appears next to the metric. |
| GA6 | Agent focused | Clicking a row focuses it: the hero shows its figure, the chip says its share of the period, the other rows and bar segments dim. |
| GA7 | Loading a step | The old figures dim to the plugin's 0.55; token blocks stack into the day columns; the readout says "Counting tokens for 3 – 9 Dec…". |
| GA8 | First load | The plugin's scrambling hero digits, empty axis, token stack; no table until data arrives. |
| GA9 | Narrow 420 px, focused | The label, legend, mix, Output and Cache columns drop; the chip wraps under the pill. |
| GL1 | Token stack (picked) | Tokens fall into each day and stack into bars, then clear. It plays where the data will land and has the chart's shape. |
| GL2 | Token odometer | The hero digits roll like a meter, faster to the right. Good for the hero only; it says nothing about the chart. |
| GL3 | Bar-building bot | A pixel agent walks the baseline; bars rise behind it. The most character, but the slowest cycle (3.5 s) for a load that is usually under 1 s. |
| GL4 | Tokenizer shimmer | Table rows as tinted token chips with a wave of light. A calm skeleton for the tables. |
| GL5 | Agent relay | The four agent dots pass a token under the dimmed old total. Small, so it fits inline with a status line. |
| OV1–2 | Overview (not picked) | Source of GA6's "% of period" chip. |
| MX1–2 | Matrix (not picked) | Source of the mix columns. |
| LG1–2 | Ledger (not picked) | Left as it was in round 1. |

All loaders are CSS keyframes on a fixed Solid tree. Only the existing scramble uses a timer. Under
`prefers-reduced-motion` each one stops and shows a still, dimmed shape.
