import { strict as assert } from "node:assert"
import { readFile } from "node:fs/promises"
import { TextEncoder } from "node:util"
import { runInNewContext } from "node:vm"
import { test } from "bun:test"

type Response = { ok: boolean; status: number; json: { output: unknown } }
type Panel = {
  enabled?: (sessionId: string) => boolean
  onClose?: () => void
  render: (view: unknown, props: { active: boolean }) => unknown
}
type Mock = {
  message: (id: string, value: unknown) => void
  setRpc: (run: () => Promise<Response>) => void
  render: (active: boolean) => void
  close: () => void
  replies: Array<{ embed: string; payload: Record<string, unknown> }>
  rpcCalls: Array<Array<unknown>>
  toasts: Array<string>
  toggles: number
  createCount: number
  closed: Array<string>
  resolveCreate: (id: string) => void
  command: { run: () => void }
}

const fixtureRpc = async (): Promise<Response> => ({
  ok: true,
  status: 200,
  json: { output: { host: "fixture" } },
})

async function harness(options: { deferredCreate?: boolean } = {}): Promise<Mock> {
  const source = await readFile(new URL("../gui/init.js", import.meta.url), "utf8")
  let message: Mock["message"] | undefined
  let panel: Panel | undefined
  let command: Mock["command"] | undefined
  const route: object | null = null
  let runRpc = fixtureRpc
  const createResolvers: Array<(id: string) => void> = []
  const replies: Mock["replies"] = []
  const rpcCalls: Mock["rpcCalls"] = []
  const toasts: Array<string> = []
  const closed: Array<string> = []
  let toggles = 0
  let createCount = 0
  const services: Record<string, unknown> = {
    Layout: { TogglePanel: () => toggles++ },
    Server: {
      RpcAsync: (...args: Array<unknown>) => {
        rpcCalls.push(args)
        return runRpc()
      },
    },
    Servers: {
      List: () => [{ key: "local", name: "Local", isLocal: true, current: true }],
      Health: () => ({ healthy: true }),
      Changed: { Connect() {} },
    },
    Sessions: { Routed: () => route, Get: () => route },
    Toast: { Info: (title: string) => toasts.push(title) },
    Embeds: {
      Available: () => true,
      CreateAsync: () => {
        createCount++
        const id = `embed-${createCount}`
        if (!options.deferredCreate) {
          return Promise.resolve(id)
        }
        return new Promise<string>((resolve) => {
          createResolvers.push(resolve)
        })
      },
      PostMessage: (id: string, payload: Record<string, unknown>) => {
        replies.push({ embed: id, payload })
        return true
      },
      Close: (id: string) => closed.push(id),
      State: () => ({ status: "ready" }),
      Message: { Connect: (callback: Mock["message"]) => (message = callback) },
      Changed: { Connect() {} },
    },
    Theme: { IsDark: () => false, Font: () => "monospace", Changed: { Connect() {} } },
    App: { Platform: "linux" },
    Console: { Error() {} },
  }
  const context = {
    module: { exports: {} as unknown },
    TextEncoder,
    require(name: string) {
      if (name === "@opencode/plugin") {
        return { defineWindow: (fn: unknown) => fn }
      }
      if (name === "@opencode/ui") {
        return { text: () => null, embed: () => null }
      }
      if (name === "./bundle") {
        return ""
      }
      throw new Error(`Unexpected require: ${name}`)
    },
  }
  runInNewContext(source, context)
  const initialize = context.module.exports as (ctx: unknown) => void
  initialize({
    GetService: (name: string) => services[name],
    CreateSignal: () => {
      let version = 0
      return { Version: () => version, Fire: () => version++ }
    },
    AddCommand: (spec: Mock["command"]) => (command = spec),
    AddPanel: (spec: Panel) => (panel = spec),
    Disposing: { Connect() {} },
  })
  assert.ok(message)
  assert.ok(panel)
  assert.ok(command)
  panel.render(null, { active: true })
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  return {
    message,
    setRpc: (run) => (runRpc = run),
    render: (active) => panel?.render(null, { active }),
    close: () => panel?.onClose?.(),
    replies,
    rpcCalls,
    toasts,
    get toggles() {
      return toggles
    },
    get createCount() {
      return createCount
    },
    closed,
    resolveCreate: (id) => {
      const resolve = createResolvers.shift()
      assert.ok(resolve)
      resolve(id)
    },
    command,
  }
}

test("Rune broker validates calls and explicitly routes through the selected server", async () => {
  const bridge = await harness()
  bridge.message("embed-1", {
    type: "rpc",
    id: "bad",
    server: "local",
    method: "server-write",
    input: {},
  })
  assert.deepEqual(structuredClone(bridge.replies.at(-1)?.payload), {
    type: "reply",
    id: "bad",
    error: "Invalid Usage Explorer request.",
  })

  bridge.message("embed-1", {
    type: "rpc",
    id: "good",
    server: "local",
    method: "info",
    input: {},
  })
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  assert.deepEqual(structuredClone(bridge.replies.at(-1)?.payload), {
    type: "reply",
    id: "good",
    value: { host: "fixture" },
  })
  assert.deepEqual(structuredClone(bridge.rpcCalls.at(-1)), [
    "token-usage.data",
    "info",
    {},
    { server: "local" },
  ])
})

test("Rune broker rejects malformed and oversized replies recoverably", async () => {
  const bridge = await harness()
  bridge.setRpc(async () => ({ ok: true, status: 200, json: { output: [] } }))
  bridge.message("embed-1", {
    type: "rpc",
    id: "malformed",
    server: "local",
    method: "info",
    input: {},
  })
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  const malformed = bridge.replies.find((item) => item.payload.id === "malformed")
  assert.ok(malformed)
  assert.match(String(malformed.payload.error), /invalid Usage Explorer response/)

  bridge.setRpc(async () => ({
    ok: true,
    status: 200,
    json: { output: { payload: "x".repeat(1024 * 1024) } },
  }))
  bridge.message("embed-1", {
    type: "rpc",
    id: "large",
    server: "local",
    method: "info",
    input: {},
  })
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  const large = bridge.replies.find((item) => item.payload.id === "large")
  assert.ok(large)
  assert.match(String(large.payload.error), /too large/)
})

test("Rune broker forwards bounded model partitions and rejects malformed pricing input", async () => {
  const bridge = await harness()
  const result = {
    cost: 1.25,
    priced: 2,
    unpriced: 0,
    unknownRoute: 0,
    eligible: 2,
    stale: false,
    models: [{ key: "openai/example", cost: 1.25, priced: 2, unpriced: 0, unknownRoute: 0 }],
  }
  bridge.setRpc(async () => ({ ok: true, status: 200, json: { output: result } }))
  const scope = {
    range: {
      scope: "range",
      window: { from: 100, to: 200 },
      focus: { kind: "model", model: "openai/example" },
      models: ["openai/example"],
      other: true,
    },
    session: { scope: "session", rootId: "ses_fixture" },
    malformed: { scope: "range" },
    tooManyModels: {
      scope: "range",
      window: { from: 0, to: 1 },
      models: Array(201).fill("openai/example"),
    },
    invalidOther: { scope: "range", window: { from: 0, to: 1 }, other: "yes" },
  }
  for (const [id, input] of Object.entries(scope)) {
    bridge.message("embed-1", { type: "rpc", id, server: "local", method: "apiPricing", input })
  }
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  assert.deepEqual(structuredClone(bridge.rpcCalls), [
    ["token-usage.data", "apiPricing", scope.range, { server: "local" }],
    ["token-usage.data", "apiPricing", scope.session, { server: "local" }],
  ])
  for (const id of ["range", "session"]) {
    const reply = bridge.replies.find((item) => item.payload.id === id)?.payload
    assert.deepEqual(structuredClone(reply?.value), result)
  }
  assert.match(
    String(bridge.replies.find((item) => item.payload.id === "malformed")?.payload.error),
    /Invalid Usage Explorer request/,
  )
  for (const id of ["tooManyModels", "invalidOther"]) {
    assert.match(
      String(bridge.replies.find((item) => item.payload.id === id)?.payload.error),
      /Invalid Usage Explorer request/,
    )
  }
})

test("pending embed is unique; close/reopen closes late allocation and retries", async () => {
  const bridge = await harness({ deferredCreate: true })
  bridge.render(true)
  assert.equal(bridge.createCount, 1)

  bridge.close()
  bridge.render(true)
  assert.equal(bridge.createCount, 1)

  bridge.resolveCreate("late-embed")
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  assert.deepEqual(bridge.closed, ["late-embed"])
  assert.equal(bridge.createCount, 2)

  bridge.resolveCreate("active-embed")
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  assert.ok(bridge.replies.some((item) => item.embed === "active-embed"))
  bridge.close()
  assert.deepEqual(bridge.closed, ["late-embed", "active-embed"])
})

test("late RPC replies are not forwarded into a replacement embed", async () => {
  const bridge = await harness()
  let resolve!: (response: Response) => void
  bridge.setRpc(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  bridge.message("embed-1", {
    type: "rpc",
    id: "stale",
    server: "local",
    method: "info",
    input: {},
  })
  bridge.render(false)
  bridge.message("embed-1", {
    type: "rpc",
    id: "inactive",
    server: "local",
    method: "info",
    input: {},
  })
  assert.equal(bridge.replies.at(-1)?.payload.error, "Usage Explorer is not active.")
  bridge.render(true)
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  resolve({ ok: true, status: 200, json: { output: { host: "old" } } })
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  assert.equal(
    bridge.replies.some((item) => item.payload.id === "stale"),
    false,
  )
})

test("shortcut without a routed session reports the specified toast without opening", async () => {
  const bridge = await harness()
  bridge.command.run()
  assert.deepEqual(bridge.toasts, ["Open a session to show token usage"])
  assert.equal(bridge.toggles, 0)
})
