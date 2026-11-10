/**
 * Result tokens the next turn pays for, from the result's characters. OpenCode records no
 * per-tool token count. The line comes from the growth of the prompt (input + cache read +
 * cache write) between consecutive assistant turns against the characters the tool results in
 * between added (r = 0.97): about 0.41 tokens per character plus about 64 per call for the call
 * itself. It is applied per call, so a turn's several calls each get their own share of its
 * characters. Always shown as an estimate.
 */
export const TOKENS_PER_CHAR = 0.41
export const TOKENS_PER_CALL = 64

export const estimateTokens = (chars: number) =>
  Math.round(TOKENS_PER_CHAR * Math.max(0, chars) + TOKENS_PER_CALL)
