# Tool calls comparison and drill-down

## At a glance

### What

Add a contribution matrix, scoped Grouped calls and Ranked calls views, and failed-call filtering.

### Why now

The approved Storyboard settles how a reader compares tool use before opening its calls.

### Key choice

Keep the existing cached call tree and two RPCs; calculate exact tool totals before display
bounds, and add an optional server-side failed-only filter to ranked pages.

Impact: `low`

## Scope

In: tool-call server aggregation and paging, the session Tool calls view, its behaviour spec and
persona flow, focused tests, and synthetic GUI evidence.

Out: session-detail layout, unrelated RPCs and views, Storyboard source, and installed checkout.

## How it works

- **Totals:** Ordinary calls from every session in the tree contribute to their actual tool's
  count, runtime, and estimated result tokens. Dispatches are excluded from those totals and from
  unfiltered ordinary rankings. The Subagents section keeps child model tokens and cost separate.
- **Bounds:** Compute tool and group totals from the full cached tree before limiting displayed
  rows. Preserve a whole-tree contribution matrix; omitted breakdown groups are labelled rather
  than used to renormalize displayed shares.
- **Views:** Tokens is the default selected measure; the selector is Tokens, Time, Calls. The
  matrix compares whole-tree measures. Selecting a matrix value scopes the drill-down to that
  tool. Grouped calls and Ranked calls retain the measure and tool/group scope when switched.
- **Ranking:** Grouped calls ranks tools/groups by the selected measure. Ranked calls sorts by
  result size, runtime, or newest; failed-only is a server-side filter so matching totals and
  pages remain accurate.
- **Subagents:** Child ordinary calls count above; dispatches do not. Dispatch wall time may
  overlap ordinary work, and child model tokens/cost remain separately attributed.

## UX / Interfaces

The approved reference and synthetic frames are in
[`docs/design/tool-calls/README.md`](../design/tool-calls/README.md). Preserve the existing
session detail and its loading, error, pagination, command masking, and row expansion behaviour.
Capture and inspect the real running app at the approved 760 px frame width, including a narrow
viewport if practical.

## Sticky surfaces

The local RPC contract is declared in `src/wire/tools.ts` and consumed by the server, GUI bridge,
and in-process typed clients shipped with this plugin. Add an optional ranked-list filter and
matching aggregate fields:

```diff
 CallsRequest: { ..., failedOnly?: boolean }
-CallsPage: { total, calls }
+CallsPage: { total, ms, tok, calls }
```

All consumers ship together; no persisted data or separately deployed clients change.

## Decisions

- **Failed calls:** Match both `error` and `timeout` statuses before ranking and paging; the
  matching total, runtime, and estimated result tokens cover all matching rows, including rows
  beyond the requested page.
- **Ranking calls measure:** Calls sorts groups by count and individual calls newest; Time and
  Tokens sort by runtime and estimated result tokens respectively.
- **Visual evidence:** Use synthetic data only. Keep captures and a brief verification note under
  `/tmp/opencode/usage-tool-calls-evidence/`.

## Tasks

- [x] Inspect RPC consumers, current expansion state, and the approved 760 px reference.
- [x] Compute exact tool totals before breakdown bounds and preserve rare dispatch visibility.
- [x] Add failed-only filtering and matching runtime/token totals to ranked pages.
- [x] Implement the contribution matrix and scoped view switching without changing session layout.
- [x] Extend the tool-call specification and session-detail persona flow.
- [x] Add targeted boundary tests and capture/inspect the running GUI.

## Verification

Done when:

- Server tests prove whole-tree ordinary totals survive more than 100 tools, child ordinary calls
  contribute, dispatches remain separate, and failed/timeout matches beyond page one are counted.
- `pnpm typecheck` and the seven targeted test files pass.
- The running app is checked at 760 px and 390 px, including scoped tabs, failure filtering and
  keyboard focus; captures and notes are in `/tmp/opencode/usage-tool-calls-evidence/`.
- The tool-call spec and flow have no lint errors; full-tree lint still reports existing errors in
  unrelated specs.

## Outcome

Implemented on `feat/tool-calls-drilldown`; plan commit `4e93322` precedes the implementation
commit. `pnpm typecheck` and the targeted server/state tests pass:

```sh
bun test test/latest-request.test.ts test/server-tool-list.test.ts \
  test/server-tool-breakdown.test.ts test/server-tool-bounds.test.ts test/tools-stats.test.ts \
  test/contract.test.ts test/parity.test.ts
```

The tool-call spec lint reports zero errors. Full-tree spec lint remains blocked by 23 existing
errors in unrelated specifications. The synthetic preview was inspected at 760 px and 390 px;
evidence is under `/tmp/opencode/usage-tool-calls-evidence/`. The preview logged only a missing
favicon 404.
