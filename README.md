<h1 align="center">OpenCode Usage Explorer</h1>

<p align="center">
  <b>See where your OpenCode tokens and dollars went, and how much Claude and Codex subscription is left.</b><br>
  Per model, per session, per tool call. A side panel for OpenCode Desktop.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/opencode-usage-explorer"><img alt="npm" src="https://img.shields.io/npm/v/opencode-usage-explorer?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/opencode-usage-explorer"><img alt="npm downloads" src="https://img.shields.io/npm/dm/opencode-usage-explorer?style=flat-square"></a>
  <a href="https://github.com/ABWalters/opencode-usage-explorer/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/ABWalters/opencode-usage-explorer?style=flat-square"></a>
  <a href="./LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-yellow?style=flat-square"></a>
  <img alt="OpenCode 2.x" src="https://img.shields.io/badge/OpenCode-2.x%20only-blue?style=flat-square">
</p>

<p align="center">
  <img src="docs/images/demo.gif" alt="Demo: hovering the daily chart, switching tokens to cost, opening the plan limits popover, then Sessions and Tool calls" width="600">
</p>
<p align="center"><sub>The demo and the smaller screenshots use synthetic preview data.</sub></p>

<p align="center">
  <img src="docs/images/totals.png" alt="Usage Explorer Totals view with synthetic preview data: tokens in the last 7 days, tokens per day by model, and a by-model table" width="720">
</p>
<p align="center"><sub>Totals on synthetic preview data.</sub></p>

## Install

```sh
opencode plugin add opencode-usage-explorer
```

Restart OpenCode Desktop, open a session and press `ctrl+cmd+U` (`ctrl+alt+U` on Linux and Windows).
Or run **Open token usage** from the command palette. The panel also has a launcher on the New tab
page and in the **+** menu.

> **OpenCode 2.x only.** Usage Explorer is written for the V2 plugin API (`@opencode/plugin` 2.x)
> and has no V1 build. See [Supported OpenCode](#supported-opencode). The side panel needs **OpenCode Desktop**: GUI plugins
> do not load in the terminal UI or in a plain `opencode serve` web page. The server half (the data
> RPC) works in any 2.x server.

## What you get

- **Totals.** Tokens or dollars for the last 24 hours, 7 or 30 days, or for today or this week. Step back
  with the arrows, one day or one week at a time. A stacked per-day chart split by model, and a by-model
  table with input, output, cache and cost.
  Click a model to focus it. One click flips every number between tokens and cost.
- **Plan limits ring.** Your Claude and Codex 5-hour and weekly windows, with the time to reset, in
  one ring in the header. Hover for a tooltip, click for every window. Amber from 80% used, red at 100%.
- **Sessions.** A block grid of your biggest sessions (area is tokens or cost). Pick one to see its
  cost drivers (output, cache read, cache write, input), cache hit rate, duration and message count.
- **Subagent timeline.** Every subagent lane on one time axis, nested under its parent, with idle gaps.
  Subagent usage rolls up into the root session.
- **Tool calls.** Which tools ran, how often, how long, how many failed, and the slowest calls.
  Shell calls are grouped by the real command (`git push`, `pnpm test`), file tools by extension,
  web fetches by host. Switch between calls, time and estimated tokens.
- **Several machines.** If Desktop is connected to more than one server, pick whose usage to show.
  Plan limits fall back to the next online machine.
- **Fast on large databases.** Every read is live, in a background worker, and covers at most 30 days.
  Nothing is cached (see [the decision](docs/decisions/2026-12-16-live-reads-capped-at-30-days.md)).

<p align="center">
  <img src="docs/images/plan-limits.png" alt="The plan limits popover showing Claude and Codex 5-hour and weekly windows" width="420">
  <img src="docs/images/sessions-cost-drivers.png" alt="Sessions block grid and a session's cost drivers" width="420">
</p>
<p align="center">
  <img src="docs/images/tool-calls.png" alt="Tool calls by time with webfetch grouped by host and the slowest calls" width="420">
  <img src="docs/images/subagent-timeline.png" alt="Subagent timeline with two subagent lanes over one time axis, and an idle gap" width="420">
</p>

## Supported OpenCode

Usage Explorer supports the latest OpenCode release only. At the time of writing that is
OpenCode 2.4.2, with database migration `20261209143635_add_env_secret`.

If your OpenCode database does not match what the plugin reads, the panel shows one message in
place of the data. It names the missing item. Plan limits keep working.

The GUI is loaded by the export name `./gui-experimental`, which OpenCode loads. The plugin also
uses experimental OpenCode host APIs, so a change in OpenCode can break the panel.

|                                          |                                                            |
| ---------------------------------------- | ---------------------------------------------------------- |
| OpenCode 2.x Desktop (latest release)    | Full panel                                                 |
| OpenCode 2.x server (any client)         | Data RPC only (`token-usage.data`)                         |
| Older OpenCode releases and OpenCode 1.x | Not supported                                              |
| Runtime                                  | The OpenCode server (Bun). Database reads run in a Worker. |

## Configuration

Usage Explorer needs no configuration. You can set one option in the plugin entry of your
OpenCode config (`opencode.jsonc`). It is the only option; there are no environment
variables of our own.

```jsonc
{
  "plugins": [
    {
      "package": "opencode-usage-explorer",
      "options": { "database": "~/.local/share/opencode/opencode.db" },
    },
  ],
}
```

| Option     | Value       | Default                                       |
| ---------- | ----------- | --------------------------------------------- |
| `database` | A file path | The database OpenCode itself uses (read-only) |

See docs/configuration.md for the details.

## What counts as usage

Only assistant messages count, as in OpenCode's own stats. Compaction messages do not count. A fork's
copied messages count once, and a negative token count counts as zero.

## Privacy

- Usage comes from your local `opencode.db`, opened read-only. Nothing is uploaded.
- Plan limits call each provider's own usage endpoint (`api.anthropic.com/api/oauth/usage` for
  Claude, `chatgpt.com/backend-api/wham/usage` for Codex) with the login OpenCode already holds.
  Usage Explorer never stores or logs that credential, and it makes no other network calls.
- Both endpoints are undocumented and can change without notice. If one breaks, only that provider's
  limits go blank; the rest of the panel keeps working.

## FAQ

**Why is a cost $0?** Usage Explorer shows the cost OpenCode recorded for each message. If a provider or
model has no recorded cost (a subscription plan, a local model), that message adds $0. Token counts
are always shown.

**Why do plan limits not show?** You need to be signed in to Claude or Codex through OpenCode.
A provider you have not connected shows as signed out; a failing endpoint shows the reason.

**How far back does it go?** Each Totals or Sessions view covers at most 30 days. Step back by calendar
day or week to see older days. Session detail covers the whole session. The limit keeps live reads
fast (see [the decision](docs/decisions/2026-12-16-live-reads-capped-at-30-days.md)).

**Does it slow OpenCode down?** The plugin reads the database live in a background Worker, so a slow
read does not hold up the OpenCode server. Nothing is cached on disk.

**Does it work with OpenCode 1?** No. Use V2.

**Can I try it without an account?** Yes: `pnpm install && pnpm preview`, then open
`http://localhost:5191/?machines=one` for synthetic data (`&theme=light`, `&capacity=near`).

## Verify the install

```sh
opencode api post "/api/rpc/token-usage.data/totals?location[directory]=$HOME" -d '{"input":{"tz":"UTC"}}'
```

## Develop

```sh
pnpm install
pnpm dev             # rebuild gui-experimental.cjs on save
pnpm build           # build the GUI bundle
pnpm typecheck
pnpm test            # bun test, TZ=UTC
pnpm check           # typecheck, oxlint, oxfmt --check, fallow and the ownership check
pnpm preview         # browser harness: http://localhost:5191/?machines=one&theme=dark|light|forest
pnpm preview-api     # same harness on your real database, served on :5192
```

Load a local checkout with `"plugins": ["/path/to/opencode-usage-explorer"]` in `opencode.jsonc`. Layout:
`index.ts` (server entry), `gui.tsx` (GUI entry), `src/wire/contract.ts` (RPC), `src/shared/` (constants and
helpers, no imports), `src/wire/` (schemas for each call), `src/model/` (pure logic, no I/O),
`src/server/` (RPC, options, plan limits), `src/server/db/` (the only code that reads the database), `src/gui/` (panel), `src/gui/ui/` (shared building blocks), `src/fleet/` (machine
selection), `preview/` (harness). Behaviour is specified in [`docs/specs/`](docs/specs/index.md), decisions in
[`docs/decisions/`](docs/decisions/).

### Preview a checkout

In the checkout or worktree you want to see, run `pnpm install` once, then `pnpm preview` and open
`http://localhost:5191/`.

- **Synthetic data:** add `?machines=one&theme=light` to the URL. It is the same fake data in every
  checkout, so two checkouts compare directly.
- **Your own database:** leave `machines` out and run `pnpm preview-api` in a second terminal. It
  reads the database read-only.
- **Screen size:** add `&width=420` for the narrow layout (default 760).

To compare two builds, make a worktree for each (`git worktree add --detach <dir> <ref>`) and run
each preview with its own port, for example `pnpm preview --port 5193`.

## Contributing

Issues and PRs are welcome. Run `pnpm check && pnpm test` before you push. `pnpm format` fixes
formatting (oxfmt), `pnpm lint` runs oxlint (the Cloudflare preset plus a few repo rules, see `oxlint.config.ts`), and `pnpm check:dead` runs fallow. Conventional
commit messages, please. Behaviour changes update the matching spec.

## License

[MIT](./LICENSE)
