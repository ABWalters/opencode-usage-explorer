# Usage Explorer · usage views by agent, model and session

Concept board for the main panel. Synthetic cast (3–16 Dec 2026, 24 sessions, agents build, plan,
explore, general; 4 fake models). Main frames are 800×900, the Desktop side pane's default width for
a wide panel; GA9 is 420 px. Serve: `dev-lease launch -- node_modules/.bin/storyboard serve --host
127.0.0.1 --port '{port}' --strictPort`. Mocks use the plugin's real CSS and components through the
`@ue` alias to the design worktree.

Data assumption: one `totals` read grouped by (model, agent, day bucket), with agent taken per
message from the DB, feeds the hero, the chart and both By agent and By model. Sessions use the
existing `sessions` read.

## Final · agreed end state, section `final`

This is the design to build. Frames are 800 px wide (F5 runs taller), and F6 is 420 px. It uses the
same components as round 3 (`round2*.tsx`) with the `donut` prop on.

Owner decisions (round 3 answers):

- Group by is **Model · Session** only. The Model view has By model and By agent tables, and each
  filters the other (R3).
- The big total shows the selected day's value. With a focused row too, it shows that day for that
  row (F3: explore on Wed, $1.67).
- A selected day stays selected when the user switches between Model and Session.
- Hovering a day in the Session view's day strip lights that day's sessions in the map.

What the final design settles:

- **The donut is always on.** On the whole period it shows the period's split, captioned with the
  range name. On a selected day it shows that day. This keeps R2's rule that the donut shows what
  the tables show, and the By model table no longer moves sideways when a day is picked. The chart
  shows the split by day; the donut answers "what is the split overall".
- **The session detail's first tab is Breakdown**, which replaces the old By agent tab (comment
  20135691). It is the Model view's own block (donut, By model, By agent), with the same columns,
  scoped to the session and to the selected day if one is set. Cost drivers, Timeline and Tool calls
  stay as built. It is a tab, not a block above the tabs, because:
  - it keeps the detail short, so Timeline and Tool calls stay one click away rather than below two
    tables;
  - like the old By agent tab, it can switch off when it adds nothing. Enable it when the session
    used more than one model or more than one agent; otherwise Cost drivers opens first, through the
    existing `resolveTab` fallback.
  Agents inside a session show no "N sessions" count.
- **Hover card while a day is selected** (F2): the card previews the hovered day and its footer
  reads "Click to show this day instead". On the selected day it reads "Click to show the whole
  period". The hovered bar comes back to near-full strength even though it is dimmed.
- **The chart readout names a cross-filter**: with explore focused, it reads "explore · Last 7 days
  $2.10", so the period figure above the bars is not mistaken for the whole period.
- **Session strip hover** (F4): the hovered bar darkens and the summary line becomes "Thu 10 Dec ·
  $9.87 · its sessions are lit · click to select". The map lights that day's blocks and fades the
  others to 0.3. A day's session can be too small to draw (the map drops tiles under 28 px), so the
  copy gives no count.

| Code | Frame | Rationale |
| --- | --- | --- |
| F1 | Model view, whole period (default) | Hero, period chart, period donut beside By model, then By agent with session counts. The filter line says how to narrow down. |
| F2 | Wed selected, hovering Fri | The hero, donut and tables show Wed. The card previews Fri and offers to switch. |
| F3 | Wed selected, explore focused (cost) | Two chips, an AND filter. The hero is $1.67, 4% of the period. The chart and By model show explore only. The explore row is lit and the other agents are dimmed. |
| F4 | Session view, whole period, hovering Thu | Strip, map, Thu's sessions lit. |
| F5 | Session view, Wed selected, one session open | The map shows Wed's sessions. The detail opens on Breakdown: $13.4 on Wed, with a donut and By model and By agent for that session on that day. |
| F6 | 420 px, Wed selected | The donut stacks above By model; Output and Cache drop. |
| F7 | Loading: period stepped back | GL1 over the bars; the old figures (period donut included) dim to 0.55. The day selection clears. |

Data, beyond round 3's gaps:

- **Breakdown in the session detail**: the session read (`wire/session.ts`) has `agents` (per run:
  model, tokens, cost) and `split` (per agent: tokens, cost). That is enough for Cost and Tokens, but
  not for the Output and Cache columns or for a day filter. Proposal: add `slices: Slice[]`, the
  Totals `Slice` shape (model × agent × day), scoped to the session, in the same session read.
  The same table components then render it unchanged. Its size is bounded by days × models ×
  agents.
- **Strip hover** uses the per-session `days` field proposed in round 3 (no new read).

## Round 3 · after review of the built lens (PR #6), section `round2`

R4 and R5 now show the Breakdown tab (see Final); the rest of round 3 is unchanged.

Frames are 800×1180 (chart, donut and two tables run taller); R6 is 420 px. Files:
`open-usage-views/round2.tsx`, `round2-tables.tsx`, `round2-sessions.tsx`, `round2-data.ts`,
`round2.css` (prefix `r2-`).

Decisions:

- **Group by is Model · Session**, with Model as the default. Agent is not a group (see R3). If
  Agent stays, the order is Model · Session · Agent (R3b).
- **The chart is the period overview.** Hovering a day shows a breakdown card next to its bar.
  Clicking a day selects it. The hero, the donut and both tables then show that day. The filter
  line under the hero says what is showing. Clear the day with its chip ×, Esc or a second click.
- **Selecting a day reads nothing new.** It filters the day × model × agent slices that are
  already loaded. A day change is instant, so it has no loading state. Only a period change loads
  (R7, GL1). Stepping the period clears the selected day.
- **Separate tables, no mix bars.** By model and By agent are plain tables. Clicking a row
  focuses it: it stays lit, the other rows dim, and the other table and the chart narrow to it.
  A table is never filtered by its own focus. This replaces the mix-bar coupling and the small
  legend chips.
- **Focus selector (e)**: dropped. The rows are the selector. The filter line uses body-size
  text (13 px) and 28 px chips with a 24 px clear target, and it keeps its height when empty.
- **Session view**: the block map from the old Sessions tab replaces the stacked bars. It uses
  the plugin's `packRows` and `tu-block`. Block area is the active metric, so the existing
  Tokens/Cost toggle is the size toggle; no second toggle is needed. A slim day strip above the
  map selects a day, and the map then re-lays that day's sessions by what they used that day.
  Clicking a block opens the detail on its By agent tab.

Data gaps (what the current responses lack):

- **Session view by day (R5)**: `SessionListItem` has period totals only. Proposal: add a
  sparse `days: {t, tokens, cost}[]` to each item in the same `sessions` read. That is at most
  100 items × 30 days. The rest of the day (the Totals day total minus the listed sessions) shows
  as one dashed "Other sessions" block. R5 caps the list at 8 to show that block; the real cap is
  50 per metric.
- **Agent session counts on a day**: `AgentInfo.sessions` is per period, so the "N sessions" label
  drops when a day is selected (R2, R6).
- Model and Agent views need nothing new: the Totals slices are day × model × agent. An hour bar
  ("Last 24 hours") selects the same way.

| Code | Frame | Rationale |
| --- | --- | --- |
| R1 | Model view, hovering Thu | The chart shows the whole period; the hover card lists that day's models with shares and says what a click does. The readout gives the period average and peak. |
| R2 | Model view, Thu selected | The day stays lit and the others step back. The hero shows the day total, and the chip says "21% of the period". The donut sits left of By model, so the table is its legend. By agent shows the same day. |
| R3 | Recommended: agent focus in the Model view | Agents live in their own table. Clicking explore narrows the chart and By model to explore. An Agent group would add only an agent-stacked chart. |
| R3b | Alternative: Agent group kept | Agents lead, the chart and donut are by agent, and By model comes second. Agents use an ink ramp, so the chart and donut are grey and hard to read. |
| R4 | Session view, whole period | Day strip, then the block map (largest and most expensive sessions), then the open session's By agent split. |
| R5 | Session view, Fri selected | The map shows Fri's sessions sized by Fri's cost, plus "Other sessions". The detail says "$4.56 on Fri 11 Dec · $4.56 in the period". |
| R6 | Narrow 420 px, Thu selected | The donut stacks above By model; the Output and Cache columns drop. |
| R7 | Loading, period stepped back | Old figures dim to 0.55; GL1 token blocks stack over the bars. |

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
