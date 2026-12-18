import { strict as assert } from "node:assert"
import { readFile } from "node:fs/promises"
import { runInNewContext } from "node:vm"
import { test } from "bun:test"

type Message = { type: string }
type Gate = (
  target: {
    opencode?: { postMessage: (value: unknown) => void }
    addEventListener: (type: string, listener: (event: Event) => void) => void
    removeEventListener: (type: string, listener: (event: Event) => void) => void
  },
  options: {
    onReady: (bridge: { postMessage: (value: unknown) => void }, queued: Array<Message>) => void
    onMessage: (message: Message) => void
    onUnavailable: () => void
    now: () => number
    pollMs: number
    timeoutMs: number
    schedule: (run: () => void, delay: number) => ReturnType<typeof setTimeout> | number
    cancelSchedule: (timer: ReturnType<typeof setTimeout> | number) => void
  },
) => () => void

test("built Rune bundle listens before bridge injection, queues messages, and times out", async () => {
  const module = { exports: "" }
  const wrapper = await readFile(new URL("../gui/bundle.js", import.meta.url), "utf8")
  runInNewContext(wrapper, { module })

  const target: {
    opencode?: { postMessage: (value: unknown) => void }
    addEventListener: (type: string, listener: (event: Event) => void) => void
    removeEventListener: (type: string, listener: (event: Event) => void) => void
  } = {
    addEventListener: (_type, listener) => (receive = listener),
    removeEventListener: () => (removed = true),
  }
  let receive: ((event: Event) => void) | undefined
  let removed = false
  let now = 0
  const timers: Array<() => void> = []
  const ready: Array<Array<Message>> = []
  const delivered: Array<Message> = []
  let unavailable = false
  const api = { postMessage() {} }
  const document = { addEventListener() {}, getElementById: () => null, body: { textContent: "" } }
  const context: Record<string, unknown> = {
    window: { document, addEventListener() {}, removeEventListener() {} },
    document,
  }
  runInNewContext(module.exports, context)
  const factory = context.UsageExplorer as { createBridgeGate: Gate }
  const stop = factory.createBridgeGate(target, {
    onReady: (_bridge, queue) => ready.push(queue),
    onMessage: (message) => delivered.push(message),
    onUnavailable: () => (unavailable = true),
    now: () => now,
    pollMs: 25,
    timeoutMs: 50,
    schedule: (run) => (timers.push(run), timers.length),
    cancelSchedule: () => undefined,
  })

  assert.ok(receive)
  receive({ detail: { type: "init" } } as CustomEvent<Message>)
  assert.equal(ready.length, 0)
  target.opencode = api
  timers.shift()?.()
  assert.deepEqual(JSON.parse(JSON.stringify(ready)), [[{ type: "init" }]])
  receive({ detail: { type: "reply" } } as CustomEvent<Message>)
  assert.deepEqual(JSON.parse(JSON.stringify(delivered)), [{ type: "reply" }])
  stop()
  assert.equal(removed, true)

  const noBridge: typeof target = {
    addEventListener() {},
    removeEventListener: () => (removed = true),
  }
  const fallbackTimers: Array<() => void> = []
  factory.createBridgeGate(noBridge, {
    onReady: () => assert.fail("bridge must remain unavailable"),
    onMessage: () => undefined,
    onUnavailable: () => (unavailable = true),
    now: () => now,
    pollMs: 25,
    timeoutMs: 50,
    schedule: (run) => (fallbackTimers.push(run), fallbackTimers.length),
    cancelSchedule: () => undefined,
  })
  now = 50
  fallbackTimers.shift()?.()
  assert.equal(unavailable, true)
})
