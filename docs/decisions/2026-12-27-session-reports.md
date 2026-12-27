# Session reports: wall time, rollups, estimates and unknown cost

Status: accepted, in the stacked change on top of the session diagnosis change (PR #5).

## Context

A head-to-head comparison against the older analysis scripts found gaps. The CLI had no tree
times or sort by them, no agent-by-model rollup, no per-group API-price estimate, and it printed
`$0.00` where the cost was unknown. Two defaults disagreed too: the tokens-per-character ratio
differed between commands, and `drivers` counted sessions in temp directories that `context` left out.

## Decisions

- **Tree time.** `sessions` gains start, end, busy time and tool run time, and sorts by them.
  Busy time is the union of work spans, so overlapping calls count once. Tool time is the sum of
  run times, as in `session`, so parallel calls each add their own.
- **Wall split.** `session` splits the wall time into busy, tool (union), model, waiting on the
  user and idle. The parts add up. The window runs to the last wait, so a wait after the last
  work is inside it.
- **Rollups.** Agent by model shows requests, tokens, mean and peak prompt. A resume is a
  subagent call that runs a child an earlier call had already started. Command text is not shown.
- **Estimates.** `--api-pricing` works per tree (`sessions`, `usage --by tree`), per agent and per
  model (`usage`), and with `--vs`. A group with no priced request is `null` in JSON and a dash in text.
- **Unknown cost.** A request that used tokens with a recorded cost of 0 has an unknown cost. Groups
  show a dash. `drivers` without `--prices` shows a dash for every USD figure.
- **Cost sort.** A cost sort warns when more than half the trees have no recorded cost, since
  the order then falls to the tie-break.
- **Tokens per character: 0.41.** It is the one ratio measured on this store (a fit on tool-result
  growth). The usual 0.25 for English prose was never measured here. The ratio is about right for
  claude-agent prompts and about 50% high for OpenAI prompts; a per-provider ratio is a later
  change, not part of this one.
- **Temp directories.** `drivers` leaves out sessions in temp directories by default, as `context`
  does, and `--include-temp` counts them. The agent totals are read by agent, so they still cover every session and can differ from the session list. This is a known gap.
- **claude-agent warning kept.** The note that a claude-agent row can add up several calls stays.
  The provider source is not in this checkout, and the snapshot data does not show calls per
  message, so the note could not be checked either way.

## Not done

- Showing command text on slow or repeated calls. It needs an owner decision.
- `drivers --vs` compare tables still print USD values for unpriced data.
- Per-provider tokens-per-character ratios.
