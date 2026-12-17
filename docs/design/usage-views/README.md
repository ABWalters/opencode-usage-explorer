# Usage panel designs (Storyboard excerpt)

The design for the Group by panel, kept so it is not lost. It is an excerpt of a
[Storyboard](https://github.com/ABWalters/storyboard) project, not part of the plugin build: it
is not type-checked, linted or formatted here. The source of truth for behaviour is
`docs/specs/group-by.md`; the reasons are in `NOTES.md` and
`docs/decisions/2026-12-17-usage-panel-group-by-lens.md`.

## What is here

- `src/usage-explorer/open-usage-views.stories.tsx`: the page. Section GA has frames GA1–GA9 (the
  panel by agent, model and session; period menu; stepped back; focus; loading; first load; 420 px).
  Section GL has the reference loaders GL1 (token stack, built) and GL2 (token odometer, kept as a
  reference only).
- `src/usage-explorer/open-usage-views/`: `lens` (the GA panel), `shared` (panel pieces), `loading`
  (GL1, GL2 and the hero scramble), each with its CSS.
- `src/usage-explorer/fixtures/`: a synthetic cast (3–16 Dec 2026, 24 fake sessions, 4 fake models).
- `shots/`: the GA1–GA9, GL1 and GL2 frames as PNG. All data is synthetic.

## Not kept

The other directions are dropped: OV (overview with cross-filter; its "% of period" chip lives on
in GA), MX (agent × model matrix; its mix bars live on in GA), LG (day ledger, which needs reads
over 30 days), and loaders GL3–GL5 (bot, tokenizer shimmer, agent relay). The "as built" baseline
frame is also dropped.

## Run it

The frames import the plugin's real GUI through an `@ue` alias. Create a Storyboard project
(skills `storyboard` and `design-storyboard`), copy `src/usage-explorer/` into it and point the
alias at a checkout of this repo in `vite.config.ts`:

```ts
resolve: { alias: { "@ue": "/path/to/opencode-usage-explorer" } }
```

Then `storyboard serve --host 127.0.0.1 --port <port> --strictPort`. The frames use plugin files
as they were at design time, so some imports may need small updates.

## Built

| Piece | Status |
| --- | --- |
| GA data (model × agent × bucket read, agent attribution, subagent roll-up) | built in the group-by data PR |
| GA panel, period stepping, focus, mix bars, By agent tab, narrow layout | built in the group-by panel PR |
| GL1 token stack | built (CSS only) |
| GL2 token odometer | reference only, not built |
