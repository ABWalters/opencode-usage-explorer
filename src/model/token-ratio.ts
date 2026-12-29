/**
 * Tokens per character of text, by provider. Every estimate of text tokens reads it: the prompt
 * text of `context` and `drivers`, and the results of tool calls in `tool-calls`. Tokenizers differ
 * between providers, so each provider with a measured ratio has its own; the rest use the default.
 */

/**
 * Tokens per character for a provider with no measured ratio. It was fitted on tool-result growth
 * (see docs/specs/tool-calls.md). The common rule of thumb for English prose, 0.25, was never
 * measured here, so it is not the default.
 */
export const DEFAULT_TOKENS_PER_CHAR = 0.41

/**
 * Tokens per character by provider, where a ratio was measured on prompt text. The measurement
 * regresses each session's measured prompt on the characters of each estimated part, within each
 * agent, so an agent's base prompt does not count as skill text. The sessions it was measured on
 * are the maintainer's own and are not in the repository.
 */
const TOKENS_PER_CHAR_BY_PROVIDER: Readonly<Record<string, number>> = {
  anthropic: 0.41,
  openai: 0.25,
}

/**
 * The ratio for a provider: the `--ratio` override when given, else the provider's measured ratio,
 * else the default. Providers that mix models (hosted routes) use the default.
 */
export function tokensPerCharOf(provider: string, override?: number): number {
  return override ?? TOKENS_PER_CHAR_BY_PROVIDER[provider] ?? DEFAULT_TOKENS_PER_CHAR
}

/**
 * The factor that scales estimated parts down so they fit the measured prompt: 1 when they already
 * fit. Scaling keeps the rest of the prompt at or above zero.
 */
export function fitScale(estimated: number, measured: number): number {
  return estimated > measured && estimated > 0 ? measured / estimated : 1
}
