# Estimate an unpriced route at another model's list rates, opt in and labelled

Status: accepted.

## Context

The estimate prices OpenAI and claude-agent requests from the rates of their own model. A
claude-agent route has no credential the estimate can read, so its requests stay unknown, and
the whole week can be unpriced. Reviewers asked for an estimate that says what the same tokens
would cost at a list price.

## Decision

- `usage --api-pricing --price-as provider/model=provider/model[,…]` prices a named route at the
  target model's list rates. It is only available with `--api-pricing`, and it is always labelled a
  list-price equivalent, in the text and in `apiPricing.priceAs`.
- The mapping is given per run. The repository ships no mapping and no personal route.
- The request to the server gains an optional `priceAs` list. The wire contract is the only
  interface change. Clients that do not send it see the same estimate as before.

## Consequences

- A user can see what a route would cost at list rates. It is not what they paid, and subscription
  use is not an invoice.
- Only `openai` and `claude-agent` rows are eligible, as the estimate already requires. A mapping
  for another provider has no effect.
- Adding a second mapping form (for example per session) would change this record.
