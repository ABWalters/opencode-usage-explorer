import { describe, expect, test } from "bun:test"
import { buildDriversReport } from "../src/model/drivers-report/report.ts"
import type { Entry, Request, Session } from "../src/model/drivers-report/types.ts"

const HOUR = 60 * 60 * 1000
const scope = { from: 0, to: 10 * HOUR, prices: {} }

/** A request with a measured prompt of `input` tokens, on the given provider's model. */
function request(start: number, model: string, input: number): Request {
  return {
    kind: "request",
    start,
    model,
    variant: "",
    agent: "build",
    finish: "stop",
    input,
    cacheRead: 0,
    cacheWrite: 0,
    output: 10,
    reasoning: 0,
    textChars: 0,
    reasoningChars: 0,
    tools: [],
  }
}

/** A user message of `chars` characters, with no skills. */
function userMessage(at: number, chars: number): Entry {
  return {
    kind: "entry",
    at,
    type: "user",
    source: "",
    notice: null,
    chars,
    skills: [],
  }
}

/**
 * One session: a first request with a 20,000-token prompt, then a 4,000-character user message,
 * then a second request. Only the message is estimated, so its share shows the ratio alone.
 */
function session(id: string, provider: string): Session {
  return {
    id,
    parent: null,
    items: [
      request(1 * HOUR, `${provider}/model`, 20_000),
      userMessage(2 * HOUR, 4000),
      request(3 * HOUR, `${provider}/model`, 30_000),
    ],
  }
}

/** The tokens one source gets in a report, summed over the requests that counted it. */
function tokensOf(sessions: Array<Session>, source: string): number {
  const row = buildDriversReport(sessions, scope).sources.find((s) => s.source === source)
  return row?.tokens ?? 0
}

describe("drivers: prompt text is priced at its provider's ratio", () => {
  // covers: drivers.cli-sources
  test("an OpenAI session prices its user message at the OpenAI ratio, an Anthropic one at its own", () => {
    const openai = tokensOf([session("o", "openai")], "user message")
    const anthropic = tokensOf([session("a", "anthropic")], "user message")
    // 4,000 characters: 0.25 tokens per character for OpenAI, 0.41 for Anthropic. Nothing is scaled.
    expect(openai).toBeCloseTo(1000, 0)
    expect(anthropic).toBeCloseTo(1640, 0)
  })

  // covers: drivers.cli-sources
  test("a provider with no measured ratio uses the default ratio", () => {
    const other = tokensOf([session("x", "some-host")], "user message")
    expect(other).toBeCloseTo(1640, 0)
  })
})
