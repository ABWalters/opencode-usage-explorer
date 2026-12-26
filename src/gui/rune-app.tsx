import { render } from "solid-js/web"
import { createSignal } from "solid-js"
import { createFleet } from "../fleet/fleet.ts"
import type { ServerSource, ServerView } from "../fleet/source.ts"
import type { UsageRpc } from "../wire/contract.ts"
import { MINUTE } from "../shared/time.ts"
import { isRecord } from "../shared/record.ts"
import { UsageView } from "./panel.tsx"
import { createBridgeGate } from "./bridge-gate.ts"
import type { HostBridge, HostMessage } from "./bridge-gate.ts"
import css from "./styles/index.css?inline"

export { createBridgeGate } from "./bridge-gate.ts"

type ServerInfo = {
  key: string
  name: string
  isLocal: boolean
  current: boolean
  state: string
  compatible: boolean
}

const isServerInfo = (value: unknown): value is ServerInfo =>
  isRecord(value) &&
  typeof value.key === "string" &&
  typeof value.name === "string" &&
  typeof value.isLocal === "boolean" &&
  typeof value.current === "boolean" &&
  typeof value.state === "string" &&
  typeof value.compatible === "boolean"
const isServerList = (value: unknown): value is Array<ServerInfo> =>
  Array.isArray(value) && value.every(isServerInfo)

declare global {
  interface Window {
    opencode?: HostBridge
  }
}

const noop = (): void => undefined

const root = document.getElementById("root")
if (!root) {
  document.body.textContent = "Usage Explorer could not start. Close and reopen the panel."
} else {
  let deliver: (message: HostMessage) => void = noop
  let stopGate: () => void = noop
  let disposeApp: () => void = noop

  stopGate = createBridgeGate(window, {
    onReady(bridge, queued) {
      const app = mount(root, bridge)
      deliver = app.receive
      queued.forEach(deliver)
      app.ready()
    },
    onMessage(message) {
      deliver(message)
    },
    onUnavailable() {
      document.body.textContent =
        "OpenCode did not provide the panel bridge. Close and reopen the panel."
    },
  })

  const cleanup = () => {
    stopGate()
    disposeApp()
  }
  window.addEventListener("pagehide", cleanup, { once: true })
  window.addEventListener("beforeunload", cleanup, { once: true })

  function mount(
    appRoot: HTMLElement,
    bridge: HostBridge,
  ): { receive: (message: HostMessage) => void; ready: () => void } {
    const [servers, setServers] = createSignal<Array<ServerInfo>>([])
    const [font, setFont] = createSignal<string>()
    const pending = new Map<
      string,
      { resolve: (message: HostMessage) => void; timer: ReturnType<typeof setTimeout> | number }
    >()
    let nextId = 0
    const request = (server: string, method: string, input: unknown) =>
      new Promise<unknown>((resolve, reject) => {
        const id = String(++nextId)
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(
            new Error("OpenCode did not answer the usage request. Retry or check the connection."),
          )
        }, 15_000)
        pending.set(id, {
          timer,
          resolve: (reply) => {
            clearTimeout(timer)
            if (reply.error) {
              reject(new Error(reply.error))
            } else {
              resolve(reply.value)
            }
          },
        })
        bridge.postMessage({ type: "rpc", id, server, method, input })
      })
    const source: ServerSource = {
      list: () => servers().map((server) => server.key),
      get(key) {
        const server = servers().find((item) => item.key === key)
        if (!server) {
          return undefined
        }
        // The host's replies are typed by the wire contract (UsageRpc). This is the one trust point.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const rpc = Object.fromEntries(
          (
            [
              "info",
              "totals",
              "apiPricing",
              "capacity",
              "sessions",
              "session",
              "sessionDay",
              "toolCalls",
              "toolCallList",
            ] as const
          ).map((method) => [method, (input: unknown) => request(key, method, input)]),
        ) as UsageRpc
        return {
          id: key,
          name: server.name,
          local: server.isLocal,
          compatible: server.compatible,
          rpc,
        } satisfies ServerView
      },
    }
    const api = createFleet(source)
    const style = document.createElement("style")
    style.textContent = css
    document.head.append(style)
    const [visible, setVisible] = createSignal(true)

    const receive = (message: HostMessage) => {
      if (message.type === "reply" && message.id) {
        pending.get(message.id)?.resolve(message)
        pending.delete(message.id)
      } else if (message.type === "init" && isServerList(message.value)) {
        setServers(message.value)
      } else if (message.type === "visibility") {
        setVisible(message.value === true)
      } else if (message.type === "font" && typeof message.value === "string") {
        setFont(message.value)
      } else if (
        message.type === "theme" &&
        (message.value === "light" || message.value === "dark")
      ) {
        document.documentElement.dataset.theme = message.value
        document.documentElement.style.colorScheme = message.value
      }
    }

    const dispose = render(
      () => (
        <UsageView
          api={api}
          font={font()}
          visible={visible}
          refreshMs={MINUTE}
          refreshOn={() =>
            servers()
              .map((server) => `${server.key}:${server.state}`)
              .join(",")
          }
        />
      ),
      appRoot,
    )
    disposeApp = () => {
      for (const request of pending.values()) {
        clearTimeout(request.timer)
      }
      pending.clear()
      dispose()
    }
    return {
      receive,
      ready: () => bridge.postMessage({ type: "ready" }),
    }
  }
}
