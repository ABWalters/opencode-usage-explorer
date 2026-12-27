# Session reports: wall time, rollups, estimates and unknown cost

Status: accepted, in the stacked change on top of the session diagnosis change.

## Context

The CLI could not show when a session tree started and ended, split its wall time, or roll up
agents by model. It could not estimate API prices per tree, per agent or per model. It printed
`$0.00` where the cost was unknown. Two defaults disagreed: the tokens-per-character ratio differed
between commands, and `drivers` counted sessions in temp directories that `context` left out.

## Decisions

- **Tree time.** `sessions` shows start, end, busy time and tool run time, and sorts by them.
  Busy time is the union of work spans, so overlapping calls count once. Tool run time is the
  sum of run times, as in `session`.
- **Wall split.** `session` splits the wall time into busy, tool busy, model, waiting on the user
  and idle. The window runs from the first work or wait to the last work or wait, so the four
  parts always add up and nothing is clamped. A question is a wait, cut out of the request that
  held it, even when no user turn follows.
- **Rollups.** The agent-by-model table shows requests, tokens, mean and peak prompt. A resume is
  a subagent call that runs a child an earlier call had already started.
- **Estimates.** `--api-pricing` works per tree (`sessions`, `usage --by tree`), per agent and
  per model (`usage`), and with `--vs`. Only the groupings with a per-group estimate get the
  column (`model`, `agent`, `tree`). Other groupings show the period total only.
- **Partial figures.** A figure that leaves out a request is marked `(partial)` in text. JSON
  gives the counts of priced, unpriced and unknown-route requests per group and per tree. A
  group with no priced request is `null` in JSON and a dash in text.
- **Text prints only what it shows.** Text estimates are computed only for the rows it prints.
  With `--vs`, the printed rows come from the table's own order, and that order is known before
  any estimate is read.
- **Unknown cost.** A request that used tokens with a recorded cost of 0 has an unknown cost.
  Groups show a dash for it, not `$0.00`. A cost sort warns when more than half the trees have
  no recorded cost.
- **Drivers without prices.** `drivers` without `--prices` shows a dash for every USD figure in
  text, including the compare tables.
- **Tokens per character: 0.41.** It is the ratio the repository fits on tool-result growth, and
  the one used by both `context` and `drivers`.
- **Temp directories.** `drivers` leaves out sessions in temp directories by default, as
  `context` does. `--include-temp` counts them. The agent totals are read by agent, so they still
  cover every session and can differ from the session list.
- **claude-agent warning kept.** The note that a claude-agent row can add up several calls stays.
  The provider source is not in this checkout, so the note could not be checked either way.

## Not done

- Showing command text on slow or repeated calls. It needs an owner decision.
- Per-provider tokens-per-character ratios.
