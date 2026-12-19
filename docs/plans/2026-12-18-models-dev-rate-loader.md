# Lazy Models.dev rate catalog

Absorbed as the rate-catalog foundation by
[the expanded estimate plan](2026-12-18-subscription-cost-estimates.md); this
plan remains the record of the completed loader work.

## At a glance

### What

Add a server-side callable catalog that resolves exact provider and offering IDs
from Models.dev v2 provider shards. It retains full pricing conditions and
serves valid cached data when the source is unavailable.

### Why now

This establishes a safe pricing-data boundary for a later estimate feature
without changing recorded costs or adding estimate UI.

### Key choice

Fetch only a fixed Models.dev provider shard, and only after an explicit lookup,
instead of loading a broad catalog or discovering provider/model names remotely.
The loader uses a persistent 24-hour cache and never participates in plugin
initialization or existing usage reads.

Impact: `high: access, persistence`

```mermaid
sequenceDiagram
  participant Caller
  participant Catalog
  participant Cache
  participant ModelsDev
  Caller->>Catalog: exact provider and offering lookup
  Catalog->>Cache: read provider entry
  alt cache fresh
    Cache-->>Catalog: rates and fetched date
  else cache stale or absent
    Catalog->>ModelsDev: new: HTTPS provider shard, optional ETag
    ModelsDev-->>Catalog: new: 200 data, 304, or failure
    Catalog->>Cache: new: persist validated rates when possible
  end
  Catalog-->>Caller: priced, unpriced, or unavailable with dates
```

The sequence shows that the external call is per-provider and occurs only on lookup.

## Scope

In: a small server module, local cache, exact lookup, conditional requests,
failure behavior, and a focused boundary test suite.

Out: estimates, estimate UI, RPC exposure, recorded-cost changes, automatic
provider aliases, live install changes, and requests to any active service.

## How it works

- **Lookup:** accept only an approved provider ID and exact model ID from that
  provider's `models` map. Never strip prefixes or fall back to another provider.
- **Network:** use the fixed HTTPS `https://models.dev/experimental/v2.0/providers/{provider}.json`
  URL, manual redirect handling, a bounded request timeout, and no credentials
  or caller identifiers in the request.
- **Cache:** store each provider's validated pricing map under
  `${XDG_CACHE_HOME:-~/.cache}/opencode-usage-explorer/models-dev/`; key files
  only by provider. Keep the upstream fetched date separate from last checked.
- **Pricing:** recognize the v2 `cost.text` input/output price, input cache
  read and 30m/12h writes, and documented input/output overrides. Retain the
  full cost object; `when` conditions and `cost.multipliers` remain opaque.
- **Failure:** a valid stale entry remains usable with stale metadata. Retry
  failures only after a short backoff. Timing anomalies mark cached data stale
  and discard impossible retry deadlines without discarding its prices.

## Decisions

### Should rate data be fetched by each lookup from a fixed public shard, or loaded proactively at startup?

Chosen: fetch lazily from one official provider shard after an explicit lookup;
persist it locally for 24 hours and revalidate it conditionally.

Why: rate data is only needed for a future estimate flow, so loading at startup
would create network activity without a consumer.

Rejected: load all providers at startup, because it widens network access and
adds latency to initialization.

Consequence: callers can trigger an HTTPS request to Models.dev for an approved
provider ID; the request contains no model, session, usage, prompt, or credential.

Door: two-way; remove the loader and its cache directory to revert.

### Should the provider-shard cache be persisted?

Chosen: store validated provider responses and metadata in a per-provider local
cache file.

Why: process restarts should reuse fresh data and outages should not erase a
previously fetched valid rate set.

Rejected: memory-only caching, because it loses the 24-hour cache on restart.

Consequence: removing the cache directory removes only downloaded rate data;
the source can be fetched again.

Door: two-way; remove the cache writer and its files to revert.

- **No pricing fallback:** an exact miss stays unpriced or unavailable; gateway,
  subscription, and prefixed-name fallbacks are excluded to avoid false rates.
- **V2 shape:** only nested `cost.text` rates are recognized. Flat legacy rates
  are not accepted without evidence they occur in this endpoint.

## Sticky surfaces

### Surface: provider cache files

Consumers: this loader only, defined in `src/server/rate-catalog.ts`.

```diff
- no persisted rate data
+ provider-keyed JSON: validated shard pricing, ETag, fetchedAt, checkedAt
```

## Ontology

- **Provider cache entry:** provider ID, exact model pricing map, optional ETag,
  source fetched date, and last checked timestamp.
- **Lookup result:** `priced` with full pricing conditions and freshness metadata;
  `unpriced` for an exact offering with no pricing; or `unavailable` when no
  usable source/cache entry exists.

## Scenarios

**Scenario: stale rates during a source outage**

```text
1. The cache has a valid OpenAI shard fetched at T1, now older than 24 hours.
2. A caller requests exact provider `openai` and offering `gpt-4o`.
3. The conditional request fails; the loader retains the validated stale shard.
→ The exact price is returned with its T1 source date and stale status; retries
  are suppressed until backoff expires.
```

## Risks

- **Upstream shape changes:** strict validation rejects malformed data; the
  focused fixture and malformed-response test cover this, while stale cache
  remains available.
- **Pricing semantics are not yet evaluated:** all source conditions are
  retained; estimation must define supported conditions before consuming them.

## Tasks

- [x] Check the verified Models.dev provider-shard and pricing shape.
- [x] Add the lazy provider catalog and persistent cache in `src/server/`.
- [x] Add focused boundary tests using a temporary cache and scripted clock/network.
- [x] Document when network access occurs and where rates are cached.

## Verification

Done when:

- The callable boundary supports lazy exact provider/model pricing, persistent
  cache, ETag revalidation, stale fallback, and malformed input rejection,
  including the nested v2 cost shape on fetch and disk reopen, plus 304 clock
  rollback revalidation without repeated requests.
  `bun test test/rate-catalog.test.ts` — passed: 12 tests, 59 assertions; no
  live service contacted.
- The plan's Mermaid sequence is valid.
  `node scripts/mermaid-check/check.mjs $HOME/.cache/wt/opencode-usage-explorer/models-dev-rates/docs/plans/2026-12-18-models-dev-rate-loader.md`
  — passed: 1 block, 0 invalid.

## Outcome

The server-side rate catalog and focused boundary tests are ready for a future
estimate consumer. Exact nested v2 text-rate paths count as priced; conditions
and multipliers remain unchanged. Cache timestamps preserve source-fetch
provenance separately from successful checks, including after clock rollback.
Nothing calls the catalog from plugin initialization or recorded-cost reads;
no RPC or estimate UI was added.
