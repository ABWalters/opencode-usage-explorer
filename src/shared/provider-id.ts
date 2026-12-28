/**
 * A models.dev provider ID, such as `openai` or `anthropic`. It names a shard URL and a cache file,
 * so it is checked before either is built.
 */
export const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
