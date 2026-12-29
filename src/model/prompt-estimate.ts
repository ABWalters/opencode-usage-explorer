/**
 * The estimate of prompt text, shared by `context` and `drivers`. Prompt text is what a model reads
 * as messages, instructions and skill text. Its tokens per character depend on the provider's
 * tokenizer, so each provider with a measured ratio has its own; the rest use the default.
 */
import { TOKENS_PER_CHAR } from "./tools/estimate.ts"

/**
 * Tokens per character of prompt text for a provider with no measured ratio. It is the ratio
 * `drivers` uses for tool results, fitted on tool-result growth.
 */
export const PROMPT_TOKENS_PER_CHAR = TOKENS_PER_CHAR

/**
 * Tokens per character of prompt text by provider, where a ratio was measured. The measurement
 * regresses each session's measured prompt on the characters of each estimated part, within each
 * agent, so an agent's base prompt does not count as skill text. The sessions it was measured on
 * are the maintainer's own and are not in the repository.
 */
const PROMPT_TOKENS_PER_CHAR_BY_PROVIDER: Readonly<Record<string, number>> = {
  anthropic: 0.41,
  openai: 0.25,
}

/**
 * The prompt-text ratio for a provider: the `--ratio` override when given, else the provider's
 * measured ratio, else the default. Providers that mix models (hosted routes) use the default.
 */
export function promptRatioOf(provider: string, override?: number): number {
  return override ?? PROMPT_TOKENS_PER_CHAR_BY_PROVIDER[provider] ?? PROMPT_TOKENS_PER_CHAR
}

/**
 * The factor that scales estimated parts down so they fit the measured prompt: 1 when they already
 * fit. Scaling keeps the rest of the prompt at or above zero.
 */
export function fitScale(estimated: number, measured: number): number {
  return estimated > measured && estimated > 0 ? measured / estimated : 1
}
