# Price a route as any models.dev provider's model, with the 5-minute cache-write rate

Status: accepted.

## Context

`--price-as` priced a route only at an OpenAI model's list rates. An Anthropic model could not be a
target, so a `claude-agent` route (which the estimate cannot read a credential for) stayed unknown
even when the owner knew the list price of the model it runs. The rate catalogue read the OpenAI
shard of models.dev only.

Anthropic lists two cache-write rates per model, one for a 5-minute lifetime and one for an hour.
OpenCode stores a write's token count but not its lifetime, so the estimate could not choose one.

## Decision

- A `--price-as` target may name any models.dev provider, such as `anthropic`. Its list rates come
  from that provider's shard, read by a catalog of its own, cached in its own file and read only when
  a target needs it. OpenAI rows keep reading the OpenAI shard, as before.
- The provider must match the models.dev provider ID pattern. The pattern is checked before a URL or
  a cache file is built from it. A provider that models.dev does not list exits 2 with its name.
- Every rate is keyed `provider/model`, from the route to the target to the catalogue. A model name
  shared by two providers never shares a rate.
- A provider that cannot be read leaves only its own routes unpriced; the other routes still price.
- An Anthropic cache write is priced at its `5m` rate, the default lifetime. The text note states
  this whenever a target is Anthropic. Other write shapes keep the rule that all write rates must
  match.

## Consequences

- A `claude-agent` route can get a list-price estimate for the first time. It is a list-price
  equivalent, not an invoice, and is labelled as such, as before.
- The 5-minute rate is a guess for writes made with the hour lifetime. Those are priced low. This is
  the cost of not recording the lifetime. A change to OpenCode that records it would replace the rule.
- The rate sources are models.dev's experimental v2 shards. Their shape is checked on read; a shard
  that does not match is unavailable, and its models are unpriced.
