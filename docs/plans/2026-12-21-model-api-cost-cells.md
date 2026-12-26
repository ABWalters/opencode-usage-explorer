# Model cost basis and API-equivalent pricing

## At a glance

Implement the approved DS1 Model-view pricing design in desktop and standalone:
one Cost column in both tables and both units; verified estimates contribute to
the Model Cost basis, ranking, shares, hero and footer, with recorded fallback
during pending, failure, or disabled pricing. Daily chart and By agent stay
recorded-only. Standalone's uncapped exact report and CLI output stay recorded.
Session Breakdown keeps its existing recorded-cost semantics.

## Implementation

- Reuse one bounded `apiPricing` request and route-discovery/pricing passes;
  return bounded provider-qualified per-model amounts and coverage counts.
- For desktop, scope pricing to retained range/day data and active named or Other
  agent focus. Keep model focus local and derive its hero amount from the shared
  per-model batch. For standalone, retain uncapped recorded model×agent
  aggregates, keyed to parent display groups, and price the exact displayed scope
  from provider-qualified model aggregates without a per-row RPC.
- Preserve real Other and synthetic overflow identities separately. Keep
  provider-qualified model grouping, request a real Other slot only when present,
  and support model and agent cross-filters from the same pricing batch.
- Keep Tokens second and Cost last in Model, Agent and session Breakdown tables
  on both adapters.
  The Model Cost column combines recorded and priced amounts, with detail on
  every priced, partial, unpriced or unknown-route row. Cost-mode Model rank,
  shares, strip, hero and footer all use that same known-value basis. A row with
  no usable estimate and no recorded spend is unpriced, not `$0.00`.
- Replace Model chart’s visible title/readout with accessible title plus DS1’s
  centered recorded total, daily/hourly average and dated peak. Keep bars,
  hover, selection and By agent cost recorded-only.
- Add Cost explanation, pending and failure info popovers and the By agent
  subagent explanation. Keep Session Breakdown costs recorded-only.
- Preserve standalone report table, CLI text and JSON v1 recorded amounts; an
  optional aggregate estimate remains separate from those values. For exact
  standalone filter comparisons, use recorded sums on both sides and label the
  basis consistently; never compare a combined numerator to a recorded
  denominator.
- When a standalone day is omitted from chart rows, refetch the clipped day
  inside its parent period while preserving its parent model/agent grouping.
- Validate the expanded host broker payload, bump Usage Explorer contract to
  v7, and update behavior spec, flow, and GUI/server compatibility docs.

## Verification

- Focused behavior tests cover candidate partitioning, provider keys, Other,
  rank/share/hero/footer math, cap boundaries, >200 model and >50 agent
  partitions, exact omitted edge days, zero cost, unavailable rates, and stale
  keys. Exercise desktop and standalone adapter behavior without deploy.
- Run focused tests and repository typecheck.
- Exercise synthetic production previews against the approved DS1 captures at
  main and narrow viewports for desktop and standalone. Check ready,
  pending-to-ready while info stays open, partial, unavailable, disabled, both
  units, keyboard behavior, fixed columns, recorded chart and Cost-mode
  ranks/totals. Save new evidence under
  `<scratch-dir>/usage-model-cost-evidence/approved/`.
- Stop preview servers. Commit locally in conventional commits. Push and PR wait
  for independent coordinator review.

## Outcome

Desktop implementation and its original preview verification are complete.
Standalone extension and combined verification are in progress.
