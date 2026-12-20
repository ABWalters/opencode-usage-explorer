# Tool calls · approved hybrid

This is the approved Tool Calls Storyboard excerpt. It contains the synthetic cast,
Solid components, page styles, and small review captures. It is design material, not
production code. No real usage records, original references, or comment store are included.

The four 760 px frames show one synthetic session:

| Frame | Shows |
| --- | --- |
| `matrix--shares` | Compare tools, then inspect a group by estimated result size. |
| `grouped--shell` | Inspect `bash → pnpm test` by time; Rank all 3 keeps that scope. |
| `ranked--failures` | Inspect a timeout and an exit 2; clear Failed only to see all calls. |
| `matrix--dispatches` | Child tools in the matrix and separate child model usage. |

The matrix shows all three measures for the whole session tree. The top selector focuses
one column and orders the drill-down. Selecting a matrix value also scopes the detail to its
tool. Switching **Grouped calls / Ranked calls** keeps the measure and tool. The total beside
the tabs reflects the drill-down filters; the matrix stays unfiltered for comparison.
**Tokens** ranks by estimated result size, **Time** by run time, and **Calls** by group count
or newest individual call (each call counts once). **Failed only** applies to the ranked list.

## What counts

The note next to Subagents reads:

> Child tool calls count above; dispatches do not. Subagents show recorded child model tokens
> and cost, not tool-result estimates. Child wall time can overlap other work.

Ordinary calls in the session tree contribute count, run time, and estimated result tokens
under their actual tool names. Dispatches are excluded from ordinary tool totals and the
unfiltered ranked list. The synthetic matrix has 26 ordinary calls and 2 dispatch records.
Child model tokens, cost, and wall time are separate from estimated tool-result tokens.

## Run and inspect

Copy this directory's `src/` into a Storyboard project. Point that project's `@ue` Vite
alias at the `src/` directory of a checkout of this repository. This lets the design import
the product's tool-call types, aggregation, ranking, formatting, and GUI styles:

```ts
resolve: { alias: { "@ue": "/path/to/opencode-usage-explorer/src" } }
```

The Storyboard project also needs the existing `@abwalters/storyboard/solid`,
`solid-js`, and `vite-plugin-solid` dependencies. From that project, run:

```sh
./node_modules/.bin/storyboard lint --strict
./node_modules/.bin/storyboard preview --no-build --host 127.0.0.1 \
  --port <port> --strictPort
```

`src/cast.ts` imports current product modules through `@ue`; no `@ue` import points back
into this excerpt. This excerpt does not include a package manifest or dependency lockfile.
