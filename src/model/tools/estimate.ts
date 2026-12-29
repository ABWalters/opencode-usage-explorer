/**
 * Result tokens the next turn pays for, from the result's characters. OpenCode records no
 * per-tool token count. The line comes from the growth of the prompt (input + cache read +
 * cache write) between consecutive assistant turns against the characters the tool results in
 * between added, at the session provider's tokens per character (see `token-ratio.ts`), plus a
 * fixed share per call for the call itself (see docs/specs/tool-calls.md). It is applied per call,
 * so a turn's several calls each get their own share of its characters. Always shown as an estimate.
 */

export const TOKENS_PER_CALL = 64

/** Tokens for `chars` characters at `tokensPerChar`, plus the per-call share. */
export const estimateTokens = (chars: number, tokensPerChar: number) =>
  Math.round(tokensPerChar * Math.max(0, chars)) + TOKENS_PER_CALL
