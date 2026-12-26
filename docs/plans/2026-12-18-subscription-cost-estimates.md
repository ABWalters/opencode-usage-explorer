# Opt-in estimates for eligible OpenAI subscription usage

Superseded before merge by
[the dynamic zero-cost pricing plan](2026-12-19-dynamic-zero-cost-pricing.md),
which removes the configured model allowlist and narrows eligibility to explicit
numeric zero-cost messages with verifiable OpenAI subscription-route metadata.

## At a glance

### What

When explicitly enabled, a separate bounded `apiPricing` RPC estimates the
API-equivalent cost of supported OpenAI subscription messages whose recorded
cost is zero or missing. It reads only the requested window/focus or session/day,
and does not share a database transaction with the recorded-usage read.

### Why now

The [rate catalog foundation](2026-12-18-models-dev-rate-loader.md) exists;
subscription estimates are its first consumer.

### Key choice

Require `fillApiPricing: true` and use exact OpenAI model IDs only. Reuse the
configured allowlist and skip rate lookup unless local classification finds a
verified subscription candidate. Estimate and qualification counts remain
separate from recorded costs.

Door: two-way; disable the option to stop estimating and revert the wire/UI
change with the code release.

Impact: `high: persistence, public surface`

Classification runs locally before rate lookup; the independent RPC returns
scope-specific estimates while recorded reads and existing cost views stay
independent.

```mermaid
flowchart TD
  classDef changed stroke-width:3px
  Request["Independent apiPricing request: exact window/focus or session/day"] --> Read["Bounded local classification read"]
  Read --> Candidate{"Verified subscription candidates?"}
  Candidate -- no --> Result["Return counts; no rate lookup"]
  Candidate -- yes --> Rates["Load configured allowlist rate snapshot"]
  Rates --> Price["Classify and price before aggregate"]
  Price --> Result
  Result --> View["Show scoped estimate and source status"]
  Recorded["Recorded usage read"] --> Existing["Recorded totals and existing cost views"]
  class Request,Read,Candidate,Rates,Price,Result,View changed
```

## Scope

In: strict opt-in config, independent bounded RPC, OpenAI subscription
eligibility, exact model allowlisting, bounded rate snapshot storage,
per-message classification and pre-cap aggregation, wire status, and additive
UI labels.

Out: non-OpenAI providers, aliases or version guessing, recorded-cost or
ranking changes, live config/install changes, network calls when disabled,
non-text pricing, conditional or batch pricing, and a redesign of the views.

## How it works

- **Config — `src/server/options.ts`:** `fillApiPricing` defaults to `false`.
  The resolved `apiPricingModels` allowlist is used by the independent pricing
  RPC; the default is the verified trio `gpt-6.2-sol`, `gpt-6-luna`, and
  `gpt-6.2-astra`. An explicit list replaces the defaults, contains exact model
  IDs, and is bounded to 32. Empty selection estimates none.
- **Independent scope — `src/wire/api-pricing.ts`, `src/server/usage.ts`:**
  `apiPricing` is a separate RPC. A request is either an exact bounded time
  window with optional model/agent/Other focus, or a root session with optional
  day window and focus. Recorded totals/session reads do not call it or wait for
  it; their reads and this RPC are not promised to share one database
  transaction. The client exposes a result only when its full server/request
  key still matches.
- **Classification — `src/server/db/api-pricing-read.ts`:** locally read only
  counted assistant messages in the requested scope, for exact allowlisted
  OpenAI models with zero/missing recorded cost and positive token usage.
  Classify route from the same database's credential metadata: OpenAI OAuth
  methods `chatgpt-browser`, `chatgpt-headless`, and
  `chatgpt-token-sharing` are subscription; a valid OpenAI API key is API;
  missing, malformed, or unrecognized metadata is unknown. Do not read or
  return credential contents. Model/agent `Other` focus excludes the named
  values in the active view.
- **Rate lookup and estimate — `src/server/usage.ts`,
  `src/server/rate-catalog.ts`, `src/model/api-pricing.ts`:** first classify
  using no rates; if no verified subscription candidates exist, return without
  catalog lookup. Otherwise load the bounded snapshot for the configured
  allowlist, classify/price locally again, and aggregate only after
  per-message pricing. Use documented global, non-batch text rates for
  uncached input, cache reads/writes, and output plus reasoning. Context is
  input plus cached tokens; support only the actual `context.gt` threshold of
  272,000. Reject other conditions, ambiguous cache-write tiers, unsupported
  units, and incomplete rates rather than guessing.
- **Snapshot and output:** the OpenAI provider shard is fetched only when
  candidates need rates, filtered locally to the allowlist, and bounded to
  1 MiB for response and persisted snapshot. Preserve ETag/TTL behavior and
  last-good fallback. A stale result keeps the original `fetchedAt` source
  date, separate from the latest check time. Return amount and priced,
  unpriced, unknown-route and eligible counts separately. Estimates never
  enter recorded cost, ranking, shares, sort order, chart bars, map areas, or
  cost-driver allocation.
- **UI:** the range hero requests its exact window and active focus; session
  detail independently requests the whole session or selected day and focus.
  Model/agent `Other` remains the complement of the named items. Show recorded
  cost and estimated API price with separate labels, counts, and stale source
  date. Keep the existing recorded-cost views unchanged.

## Decisions

### Should estimates change recorded cost or existing cost-based rankings?

Chosen: keep estimates and qualification counts separate; existing cost-based
ranking and visualizations remain based only on recorded cost.

Why: estimates are API-equivalent prices, not charges OpenCode recorded.
Combining them changes row order against the displayed recorded-cost values.

Rejected: fill recorded cost or rank by recorded cost plus estimate, because
consumers could confuse inferred amounts with recorded spend.

Consequence: comparison appears in a separate caption and never alters existing
aggregate totals, rank order, or visual encodings.

Door: two-way; revert the UI and contract together and remove the estimator.

### Should subscription eligibility inspect credential records?

Chosen: join each usage message's credential ID to its same-database
credential row and return only the narrow eligibility classification.

Why: a subscription estimate must not rely on provider name alone; reading
credential contents is unnecessary to make that distinction.

Rejected: estimate all OpenAI messages, because API-key usage would be
misclassified as subscription usage.

Consequence: malformed or absent credential metadata is unclassified and
cannot produce an estimate; secret contents never enter the estimate pipeline.

Door: two-way; remove the join and the subscription estimate path.

- **Default selection:** the three exact model IDs listed in How it works are
  the opt-in default, verified in the official OpenAI shard. Explicit IDs
  replace, rather than extend, that default; aliases and version inference are
  not supported.
- **Pricing semantics:** use per-message tokens and standard global text rates.
  Apply only the known OpenAI context threshold condition (`context.gt` 272,000);
  reject other conditions, ambiguous cache writes, and unsupported units.
- **Bounded allowlist:** cap explicit selection at 32 exact IDs. This is a
  local implementation bound, not an upstream catalog limit.
- **Coverage counts:** count per-message priced, eligible-but-unpriced, and
  unknown-route classifications. Known other routes are not unknown and do
  not enter these counts. Only positive-token, zero/missing-cost messages can
  be priced; never infer a route from a model/provider name or zero cost.

## Sticky surfaces

### Surface: plugin options

Consumers: users' OpenCode plugin config; options are defined in
`src/server/options.ts`.

```diff
   options: {
     database?: string
+    fillApiPricing?: boolean
+    apiPricingModels?: string[]
   }
```

### Surface: persisted rate snapshot

Consumers: the estimate path only; the current cache foundation is defined in
`src/server/rate-catalog.ts`.

```diff
- provider cache retains the validated provider model map
+ selection-keyed snapshot retains bounded supported rates for selected IDs
```

### Surface: versioned RPC contract

Consumers: the plugin server and GUI client, which must ship the same contract;
version is defined in `src/wire/info.ts`.

```diff
- contract version 5; recorded-cost aggregate
+ contract version 6; separate estimate amount and qualification counts
```

## UX / Interfaces

Keep existing rankings, tables, chart, map, shares, and cost-driver allocations
unchanged. There is no settings control in the GUI; opt-in is through plugin
configuration. When enabled, label existing cost units and columns "Recorded
cost". Add a two-line caption after period/unit controls in the hero and a
separately scoped equivalent in session/day detail:

```text
Recorded cost $12.34    Est. API price $2.22 (not a charge)
Verified ChatGPT subscription messages: 8 priced, 2 unpriced · Unknown route: 3
```

Use the existing mono body type; amount bold/tabular, wrap instead of
truncating, and keep “not a charge” and coverage visible.
Expand “Est.” to “Estimated” for assistive technology. Announce a
user-triggered scope change once. Never add the two amounts.

| Area                | Shows                                     | Action                         |
| ------------------- | ----------------------------------------- | ------------------------------ |
| Hero caption        | Recorded cost; scoped estimate and counts | Existing period/day/focus      |
| Session/day detail  | Independent cost, estimate, and counts    | Existing session/day selection |
| Existing cost views | Recorded-cost values and order unchanged  | Existing controls              |

| State                                 | What the user sees                                                     |
| ------------------------------------- | ---------------------------------------------------------------------- |
| Disabled                              | Existing recorded usage; no estimate status or rate fetch              |
| Priced messages                       | Estimate and all three counts, including zeros                         |
| None priced; some unpriced or unknown | Unavailable (not `$0.00`) and actual counts                            |
| All routes verified non-subscription  | Not applicable; all counts zero                                        |
| No usage                              | Keep current empty-range message; omit caption                         |
| Lookup pending or failed              | Keep recorded usage; show Loading… or Unavailable, no old-scope result |
| Stale last-good snapshot              | Show estimate with stale status and original fetched source date       |

## Scenarios

**Scenario: paid, subscription, and unknown routes use one exact model**

```text
1. Three messages use `gpt-6.2-sol`; one has positive recorded cost.
2. One zero-cost message has an eligible OpenAI OAuth credential; one has an
   API-key credential; one has missing or unrecognized credential metadata.
3. Only the eligible subscription message with positive tokens is estimated;
   API-key usage and unknown route are not priced.
4. The unknown route increments its own count; known API-key usage does not.
→ The caption shows a separate estimate and qualification counts; all existing
  recorded-cost ranking and visuals remain unchanged.
```

**Scenario: stale rates and a selected date span**

```text
1. An enabled scope has a valid last-good OpenAI snapshot; refresh fails.
2. The hero and session detail make separate scoped `apiPricing` requests;
   recorded usage reads remain independent.
3. Each request classifies its own counted messages, then prices before
   aggregation; the session never reuses the hero result.
4. Unknown routes and unsupported rates stay unpriced; no fallback is invented.
→ The stale label retains the original fetched date, scopes do not leak into
  each other, and recorded costs, ranks, and visualizations are unchanged.
```

## Risks

- **Independent reads:** recorded usage and estimates may observe different
  database snapshots because they are separate bounded reads; the UI labels
  them separately and does not promise transaction-level consistency.
- **Rate shard growth:** oversized or malformed response/snapshot must not
  overwrite a valid last-good snapshot; cover the decoded and disk limits.
- **Scope leakage:** a result for an earlier window, focus, or session could
  appear after navigation; key/validate the complete server/request and discard
  outdated responses.

## Tasks

- [x] Resolve the opt-in allowlist and bound accepted model selections.
- [x] Add an independent, scoped `apiPricing` RPC with local route classification
      before rate lookup and per-message pricing before aggregation.
- [x] Bound the selected rate snapshot, preserve source fetch date on stale
      fallback, and reject unsupported or ambiguous pricing terms.
- [x] Add separate estimate/status output and labels without changing recorded
      cost views.

## Verification

Done when:

- The dedicated API-pricing and bounded-read tests cover candidate gating,
  scope/focus, route classification, pricing, and stale rates.
  `bun test test/api-pricing-read.test.ts test/server-api-pricing.test.ts test/rate-catalog.test.ts test/api-pricing.test.ts test/server-bounds.test.ts test/totals-model.test.ts test/rpc-contract.test.ts` — 31 passed.
- Recorded usage remains independent, and the UI has separate scoped estimates.
  Synthetic fixture captures: `/tmp/opencode/usage-pricing-evidence/async/`.
  These do not establish behavior against a live coherent database through the GUI.
- The session scope, DST chart alignment, and overflow fixes passed 14 focused tests
  (`TZ=UTC bun test test/totals-model.test.ts test/server-bounds.test.ts test/session-pricing-scope.test.ts`).
- `pnpm typecheck` passed after the scope and contract fixes.
- The plan's Mermaid flow passes the repository Mermaid checker.
  `mise run mermaid:check docs/plans/2026-12-18-subscription-cost-estimates.md` —
  passed: 1 block, 0 invalid.

## Outcome

Implemented as an independent bounded pricing RPC. Recorded reads remain
independent; classification precedes conditional rate lookup, and separate
estimate labels preserve recorded-cost views. Both focused test commands and
typecheck passed. Visual evidence is synthetic rather than a live database
exercised through the GUI.
