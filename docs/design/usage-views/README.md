# Usage panel designs (Storyboard excerpt)

The design for the usage panel, kept so it is not lost. It is an excerpt of a
[Storyboard](https://github.com/ABWalters/storyboard) project, not part of the plugin build: it
is not type-checked, linted or formatted here. The source of truth for behaviour is
`docs/specs/`; the reasons are in `NOTES.md` and the decisions in `docs/decisions/`
(the current one is `2026-12-17-model-session-views.md`).

## The final design

`NOTES.md` section **Final** is the agreed end state: Group by Model or Session, day selection,
By model and By agent tables that filter each other, the session map with its day strip, and the
session Breakdown tab. Its frames are F1 to F7:

| Frame | Shows |
| --- | --- |
| F1 | Model view, whole period (the default) |
| F2 | Wednesday selected, hovering Friday: the card offers to switch |
| F3 | Wednesday selected, explore focused, in cost |
| F4 | Session view, whole period, hovering Thursday |
| F5 | Session view, Wednesday selected, one session open on Breakdown |
| F6 | 420 px, Wednesday selected |
| F7 | Loading after stepping the period back |

## What is here

- `src/usage-explorer/open-usage-views.stories.tsx`: the page. Sections `final` (F1–F7), `round2`
  (R1–R7), `ga` (GA1–GA9), `gl`, `ov`, `mx`, `lg` and `k0`.
- `src/usage-explorer/open-usage-views/round2*.tsx`, `round2.css`, `round2-data.ts`: the final
  components. They are round 3 with the donut always on, and the session Breakdown tab.
- `src/usage-explorer/open-usage-views/` (`lens`, `shared`, `loading`, and the other directions):
  the earlier components, each with its CSS.
- `src/usage-explorer/fixtures/`: the synthetic cast (3–16 Dec 2026, 24 fake sessions, 4 fake models).
- `shots/final-f1.png` to `final-f7.png`: the approved frames, compressed. `shots/built-*.png`: the
  built panel on the preview's synthetic cast, in the same frames (see below).
- `shots/ga*`, `shots/gl*`: the round 1 frames as PNG. All data is synthetic.

## Superseded and not picked

| Frames | Status |
| --- | --- |
| R3b (Agent group kept) | Rejected. Agents live in the Model view's By agent table (R3, F1 and F3). |
| R4, R5 "By agent" session tab | Now the Breakdown tab (F5). |
| GA1 (Group by Agent), GA6 (agent focus in that group), GA9 (narrow agent focus) | Superseded. The Model view's By agent table takes their place. |
| GA2, GA3, GA4, GA5, GA7, GA8, GL1 | Still current in substance; the final frames rebuild them. |
| OV1–2, MX1–2, LG1–2, GL3–GL5, K0 | Not picked. |

The record of why is `docs/decisions/2026-12-17-usage-panel-group-by-lens.md` (amended by
`2026-12-17-model-session-views.md`).

## What is built

| Piece | Status |
| --- | --- |
| Group by Model or Session, the Model view with day selection and focus, the session map and day strip, the Breakdown tab | built (the group-by panel and session PRs) |
| The 30-day period and stepping, the plan limits ring | built |
| GL1 token stack | built (CSS only) |
| GL2 token odometer | reference only, not built |
| Agent group, overview, matrix, day ledger, GL3–GL5 | not built |

`shots/built-*.png` are captures of the built panel with `pnpm preview` (`?machines=one`,
`theme=light`), clock set to 16 Dec 2026 15:30. The built panel differs from the frames in small
ways, such as a session list under the map. The differences are listed in the pull request that
added these files.

## Run it

The frames import the plugin's real GUI through an `@ue` alias. Create a Storyboard project
(skills `storyboard` and `design-storyboard`), copy `src/usage-explorer/` into it and point the
alias at a checkout of this repo in `vite.config.ts`:

```ts
resolve: { alias: { "@ue": "/path/to/opencode-usage-explorer" } }
```

Then `storyboard serve --host 127.0.0.1 --port <port> --strictPort`. The frames use plugin files
as they were at design time, so some imports may need small updates.
