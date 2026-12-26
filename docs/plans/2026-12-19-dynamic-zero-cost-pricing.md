# Dynamic rates for zero-cost OpenAI subscription usage

## At a glance

### What

When `fillApiPricing` is explicitly enabled, independently estimate API-equivalent
cost for positive-token assistant messages with an explicitly recorded numeric
zero and verified OpenAI ChatGPT OAuth route. Discover exact model IDs from the
requested messages instead of a configured model list.

### Why now

This revises the unmerged [estimate plan](2026-12-18-subscription-cost-estimates.md)
for PR [#16](https://github.com/ABWalters/opencode-usage-explorer/pull/16).

### Key choice

Discover exact OpenAI IDs only from eligible messages in the requested scope, then
fetch only the fixed public OpenAI shard as needed. Claude's shared `claude-agent`
route cannot distinguish subscription from API-key/custom use in Rune 2.6.4, so
Claude-looking zero-cost messages remain unknown and trigger no fetch.

Door: two-way; disable `fillApiPricing` to stop lookups and revert the implementation
without changing recorded costs or the existing UI.

Impact: `high: access, persistence`

The sequence shows that local route qualification gates the single-provider lookup.

```mermaid
sequenceDiagram
  participant Caller
  participant RPC
  participant SQLite
  participant Cache
  participant OpenAI shard
  Caller->>RPC: new: fillApiPricing opt-in, exact scope/focus
  RPC->>SQLite: classify scoped explicit-zero assistant messages
  SQLite-->>RPC: per-model aggregates and route counts, no credential data
  alt one or more eligible OpenAI messages
    RPC->>Cache: resolve requested exact IDs
    Cache->>OpenAI shard: new: fixed public shard, when required
    OpenAI shard-->>Cache: rates, ETag, or failure
  else no eligible messages
    RPC->>RPC: new: return without network lookup
  end
  RPC-->>Caller: scoped estimates and route/coverage counts
```

## Scope

In: strict opt-in for the existing independent `apiPricing` RPC; local discovery
and route qualification from the requested scope; dynamic exact OpenAI model
lookup; bounded provider-level cache behavior; and focused tests.

Out: changing recorded costs or existing UI; fetching for Claude, other providers,
or unknown routes; configured model lists or hardcoded model IDs; active-login
guessing; remote/private usage transmission; and changes to other RPCs.

## How it works

- **Opt-in and scope — `src/server/options.ts`, `src/server/usage.ts`:** only
  `fillApiPricing` enables estimates. The independent RPC uses the exact requested
  window/focus or session/day scope. Recorded-usage reads and UI remain unchanged.
- **Candidate read — `src/server/db/api-pricing-read.ts`:** inspect counted
  assistant messages with positive token usage and an explicitly recorded numeric
  cost of zero. Join credential metadata in the same historical SQLite route.
  Do not treat missing cost as zero, read credential contents, infer login state,
  or send usage data remotely.
- **Route and model — `src/server/db/api-pricing-read.ts`:** only verified
  OpenAI ChatGPT OAuth methods qualify. Discover model IDs verbatim from those
  messages; do not use a model list, aliases, prefix removal, or version guessing.
  Keep paid/API-key, missing, malformed, and unrecognized routes separate from
  subscription candidates.
- **Claude boundary — route classification:** Rune 2.6.4 maps Claude subscription
  and API-key/custom routes to the shared external `claude-agent` route; persisted
  aliases do not prove which route a message used. Count an eligible-looking
  zero-cost Claude message as unknown and never fetch for Claude. Do not advertise
  Claude estimates unless future per-message metadata proves its route.
- **Lookup and cache — `src/server/rate-catalog.ts`:** coalesce requests by
  provider and use ETag revalidation. Fetch only the fixed public OpenAI provider
  shard; send no model, scope, usage, or credentials. Retain only requested rates
  and negative lookup coverage in a bounded provider disk cache. Keep a bounded
  ephemeral index for warm additions; a cold missing model requires an
  unconditional shard fetch. A refresh reprojects retained and newly requested
  IDs into the bounded disk cache.
- **Bounds and fallback:** cap decoded shard and persisted provider data at
  1 MiB, use a 24-hour freshness window and failure backoff. On failure, use
  covered last-good rates with their original source date; do not estimate
  uncovered IDs. No provider other than OpenAI is fetched.
- **Pricing and result:** price only supported OpenAI text terms. The optional
  public `context.gt` condition may be applied from message data; ambiguous cache
  writes or unsupported terms remain unpriced. Report scoped priced, unpriced,
  and unknown-route counts separately from recorded usage.

## Decisions

### Should rate lookup use a hardcoded model list or discover IDs from scoped messages?

Chosen: discover exact IDs from positive-token assistant messages with explicit
recorded numeric zero that pass local OpenAI subscription-route qualification.

Why: unfamiliar exact IDs can be priced without model-list maintenance, while
local qualification prevents unrelated usage from triggering lookup.

Rejected: configured or hardcoded IDs, because they omit unfamiliar models and
are not evidence that a scoped message is eligible.

Consequence: an eligible message can trigger a request for the public OpenAI shard;
the request exposes no model, scope, usage, credential, or private session data.

Door: two-way; disable the opt-in or revert this lookup path.

### Should zero-cost Claude messages be fetched and estimated?

Chosen: classify eligible-looking messages on the shared `claude-agent` route as
unknown and never fetch Claude rates.

Why: Rune 2.6.4 uses the same external route for subscription and API-key/custom
use, and persisted aliases do not establish per-message provenance.

Rejected: infer subscription from zero cost or stored aliases, because either can
misclassify API-key/custom usage as subscription usage.

Consequence: Claude estimates are absent; no Claude provider request is made.

Door: two-way; add no Claude estimate path unless provable per-message route
metadata becomes available.

- **Explicit zero only:** missing, null, or non-numeric cost is not zero; positive
  tokens and the exact requested scope are required.
- **No active identity discovery:** use only historical same-database credential
  metadata joined to each message; never inspect active logins or remote private data.
- **Cache coverage:** warm index entries can serve additions; a cold uncovered ID
  requires an unconditional fixed-shard fetch. A failed refresh never invents a rate.

## Sticky surfaces

### Surface: provider cache files

Consumers: the opt-in estimate path only; the cache is defined in
`src/server/rate-catalog.ts`.

```diff
- persisted provider cache keeps the validated full model map
+ persisted provider cache keeps bounded requested rates and negative coverage
```

## Scenarios

**Scenario: same model, paid, subscription, and unknown routes**

```text
1. In one exact scope, positive-token messages use the same unfamiliar OpenAI ID.
2. One has an explicit numeric zero and verified ChatGPT OAuth metadata; another
   is paid/API-key; a third has missing or unrecognized route metadata.
3. Only the verified subscription message discovers the exact ID and can trigger
   OpenAI lookup; paid and unknown routes are not priced.
→ The result keeps all three classifications distinct; recorded cost is unchanged.
```

**Scenario: Claude route cannot prove subscription**

```text
1. A positive-token Claude assistant message has explicit numeric zero.
2. Its persisted route is `claude-agent`, shared by subscription and API-key/custom.
3. The classifier records unknown route and performs no provider lookup.
→ No Claude estimate or fetch occurs; no login or remote usage data is inspected.
```

## Risks

- **Cache coverage misses:** a cold missing ID needs an unconditional shard fetch;
  cover warm additions, cold misses, refresh reprojection, and bounded cache data
  in the rate-catalog tests.
- **Route ambiguity:** credential metadata could be absent or unrecognized; keep
  those messages unknown and unpriced in the classification tests.
- **Stale data confusion:** stale covered rates could look current; return their
  original source date and never price an uncovered ID.

## Tasks

- [x] Remove model-list and hardcoded-ID eligibility; discover exact IDs from
      scoped positive-token, explicit-zero candidate messages.
- [x] Classify OpenAI routes from historical same-database metadata; keep Claude's
      shared route unknown with no fetch.
- [x] Add provider-level coalescing, ETag refresh, bounded requested-rate and
      negative-coverage persistence, and warm ephemeral coverage.
- [x] Preserve independent scope/focus behavior, original stale source dates,
      and unchanged recorded usage/UI.

## Verification

Done when:

- Tests show an unfamiliar exact OpenAI ID is discovered without a model list, and
  same-model paid, subscription, unknown, and Claude routes remain distinct.
- Tests cover warm additions, cold missing-model fetch, ETag/304, refresh
  reprojection, bounded cache persistence, and stale source-date fallback.
- Tests prove exact scope/focus, no fetch without eligible candidates, and
  nonblocking unchanged recorded-usage behavior.
- `mise run mermaid:check docs/plans/2026-12-19-dynamic-zero-cost-pricing.md`
  passes.

## Outcome

The scope-driven option replaces the fixed model list. Verified OpenAI routes
can contribute estimates; ambiguous Claude Agent routes count as unknown.
The recorded view is still independent of rate lookup. The focused cache,
classification, estimate, options, and RPC suite passed (35 tests), followed by
`pnpm typecheck` and `git diff --check`.
