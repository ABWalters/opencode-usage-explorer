const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const bundle = require("./bundle")

const methods = new Set([
  "info",
  "totals",
  "apiPricing",
  "capacity",
  "sessions",
  "session",
  "sessionDay",
  "toolCalls",
  "toolCallList",
])
const MAX_REPLY = 1024 * 1024 - 1024
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

const optionalNames = (names, max) =>
  names === undefined ||
  (Array.isArray(names) && names.length <= max && names.every((name) => typeof name === "string"))

function validPriceInput(value) {
  const validWindow = (window) =>
    isRecord(window) && Number.isFinite(window.from) && Number.isFinite(window.to)
  const { scope, window, focus, rootId } = value
  if (
    value.models !== undefined &&
    (!Array.isArray(value.models) ||
      value.models.length > 200 ||
      !value.models.every(
        (model) => typeof model === "string" && model.length > 0 && model.length <= 512,
      ))
  ) {
    return false
  }
  if (value.other !== undefined && typeof value.other !== "boolean") {
    return false
  }
  if (scope === "range") {
    if (!validWindow(window)) {
      return false
    }
  } else if (scope === "session") {
    if (
      typeof rootId !== "string" ||
      rootId.length === 0 ||
      rootId.length > 256 ||
      (window !== undefined && !validWindow(window))
    ) {
      return false
    }
  } else {
    return false
  }
  if (focus === undefined) {
    return true
  }
  if (!isRecord(focus)) {
    return false
  }
  if (focus.kind === "model") {
    return typeof focus.model === "string"
  }
  if (focus.kind === "agent") {
    return typeof focus.agent === "string"
  }
  return (
    focus.kind === "other" &&
    optionalNames(focus.namedModels, 200) &&
    optionalNames(focus.namedAgents, 50)
  )
}

function validInput(method, value) {
  if (!isRecord(value)) {
    return false
  }
  if (method === "info") {
    return Object.keys(value).length === 0
  }
  if (method === "apiPricing") {
    return validPriceInput(value)
  }
  if (method === "capacity") {
    return value.force === undefined || typeof value.force === "boolean"
  }
  if (method === "totals") {
    return (
      Number.isFinite(value.from) &&
      Number.isFinite(value.to) &&
      (value.bar === "hour" || value.bar === "day") &&
      (value.tz === undefined || typeof value.tz === "string")
    )
  }
  if (method === "sessions") {
    return (
      Number.isFinite(value.from) &&
      Number.isFinite(value.to) &&
      Array.isArray(value.models) &&
      value.models.length <= 200 &&
      value.models.every((model) => typeof model === "string") &&
      Number.isFinite(value.limit) &&
      (value.tz === undefined || typeof value.tz === "string") &&
      (value.model === undefined || typeof value.model === "string")
    )
  }
  if (method === "session" || method === "sessionDay") {
    return (
      typeof value.id === "string" &&
      value.id.length > 0 &&
      value.id.length <= 256 &&
      Array.isArray(value.models) &&
      value.models.length <= 200 &&
      value.models.every((model) => typeof model === "string") &&
      (value.tz === undefined || typeof value.tz === "string") &&
      (method !== "sessionDay" || (Number.isFinite(value.from) && Number.isFinite(value.to)))
    )
  }
  if (method === "toolCalls") {
    return typeof value.id === "string" && value.id.length > 0 && value.id.length <= 256
  }
  if (method === "toolCallList") {
    return (
      typeof value.id === "string" &&
      value.id.length > 0 &&
      value.id.length <= 256 &&
      ["slowest", "largest", "newest"].includes(value.sort) &&
      Number.isFinite(value.offset) &&
      Number.isFinite(value.limit) &&
      (value.tool === undefined || typeof value.tool === "string") &&
      (value.group === undefined || typeof value.group === "string")
    )
  }
  return false
}

function serverList(Servers) {
  return Servers.List().map((server) => {
    const health = Servers.Health(server.key)
    return {
      key: server.key,
      name: server.name,
      isLocal: server.isLocal,
      current: server.current,
      state: health?.healthy ? "connected" : server.state,
      compatible: !health?.incompatible,
    }
  })
}

module.exports = plugin.defineWindow((ctx) => {
  const Layout = ctx.GetService("Layout")
  const Server = ctx.GetService("Server")
  const Servers = ctx.GetService("Servers")
  const Sessions = ctx.GetService("Sessions")
  const Toast = ctx.GetService("Toast")
  const Embeds = ctx.GetService("Embeds")
  const Theme = ctx.GetService("Theme")
  const font = () => Theme.Font("mono")
  const App = ctx.GetService("App")
  const theme = () => (Theme.IsDark() ? "dark" : "light")
  const changed = ctx.CreateSignal()
  let embed
  let embedError
  let active = false
  let disposed = false
  let generation = 0
  let createPending

  const send = (type, value, target = embed) => {
    if (!target || target !== embed) {
      return
    }
    const payload = type === "reply" && isRecord(value) ? { type, ...value } : { type, value }
    Embeds.PostMessage(target, payload)
  }
  const init = () => send("init", serverList(Servers))
  const deactivate = () => {
    const changedState = active || embed || createPending || embedError
    active = false
    generation++
    embedError = undefined
    if (embed) {
      Embeds.Close(embed)
    }
    embed = undefined
    if (changedState) {
      changed.Fire()
    }
  }
  const command = () => {
    if (!Sessions.Routed()) {
      Toast.Info("Open a session to show token usage")
      return
    }
    Layout.TogglePanel("usage")
  }
  const ensureEmbed = () => {
    if (!active || disposed || embed || createPending || embedError) {
      return
    }
    const task = { generation: ++generation }
    createPending = task
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Token usage</title></head><body style="margin:0"><div id="root"></div><script>${bundle}</script></body></html>`
    Embeds.CreateAsync({ html, title: "Token usage" })
      .then((id) => {
        if (createPending === task) {
          createPending = undefined
        }
        if (disposed || !active || task.generation !== generation) {
          Embeds.Close(id)
          changed.Fire()
          ensureEmbed()
          return
        }
        embed = id
        init()
        send("theme", theme())
        send("font", font())
        send("visibility", true)
        changed.Fire()
      })
      .catch((error) => {
        if (createPending === task) {
          createPending = undefined
        }
        if (disposed) {
          return
        }
        if (!active || task.generation !== generation) {
          ensureEmbed()
          return
        }
        embedError = "The embedded view could not open. Restart OpenCode Desktop and try again."
        ctx.GetService("Console").Error("Usage Explorer embed failed", String(error))
        changed.Fire()
      })
  }
  ctx.AddCommand({
    id: "open",
    title: "Open token usage",
    bind: /mac/i.test(App.Platform || "") ? "ctrl+meta+u" : "ctrl+alt+u",
    run: command,
  })
  ctx.AddPanel({
    id: "usage",
    title: "Token usage",
    icon: "window-analytics",
    wide: true,
    enabled: (sessionId) => !!Sessions.Get(sessionId),
    render(_view, props) {
      changed.Version()
      if (!props.active) {
        deactivate()
        return null
      }
      active = true
      if (embedError) {
        return ui.text(embedError)
      }
      if (!Embeds.Available()) {
        return ui.text("Embedded views are not available in this build.")
      }
      if (embed && Embeds.State(embed).status === "unavailable") {
        return ui.text("The embedded view is unavailable. Close and reopen the panel.")
      }
      ensureEmbed()
      return embed ? ui.embed({ embed, label: "Token usage" }) : ui.text("Opening Token usage…")
    },
    onClose: deactivate,
  })
  Embeds.Message.Connect((id, message) => {
    if (!isRecord(message)) {
      return
    }
    if (id !== embed || !active) {
      if (message.type === "rpc" && typeof message.id === "string") {
        Embeds.PostMessage(id, {
          type: "reply",
          id: message.id,
          error: "Usage Explorer is not active.",
        })
      }
      return
    }
    if (message.type === "ready") {
      init()
      send("theme", theme())
      send("font", font())
      send("visibility", active)
      return
    }
    if (
      message.type !== "rpc" ||
      typeof message.id !== "string" ||
      message.id.length > 80 ||
      typeof message.server !== "string" ||
      !methods.has(message.method) ||
      !validInput(message.method, message.input)
    ) {
      if (typeof message.id === "string") {
        send("reply", { id: message.id, error: "Invalid Usage Explorer request." }, id)
      }
      return
    }
    const listed = Servers.List().some((server) => server.key === message.server)
    const health = listed && Servers.Health(message.server)
    if (!listed || !health?.healthy) {
      send("reply", { id: message.id, error: "That machine is offline." }, id)
      return
    }
    Server.RpcAsync("token-usage.data", message.method, message.input, { server: message.server })
      .then((response) => {
        if (!response.ok) {
          throw new Error(response.error || `Server returned HTTP ${response.status}`)
        }
        const value = response.json?.output
        const serialized = JSON.stringify(value)
        const byteLength =
          typeof serialized === "string"
            ? new TextEncoder().encode(serialized).byteLength
            : Infinity
        if (byteLength > MAX_REPLY) {
          throw new Error("The server response is too large to display.")
        }
        if (!isRecord(value)) {
          throw new Error("The server returned an invalid Usage Explorer response.")
        }
        send("reply", { id: message.id, value }, id)
      })
      .catch((error) =>
        send(
          "reply",
          {
            id: message.id,
            error: String(error?.message || error).slice(0, 1000),
          },
          id,
        ),
      )
  })
  Servers.Changed.Connect(init)
  Theme.Changed.Connect(() => send("theme", theme()))
  Embeds.Changed.Connect((id) => {
    if (id === embed && Embeds.State(id).status === "unavailable") {
      embedError = "The embedded view is unavailable. Close and reopen the panel."
      changed.Fire()
    }
  })
  ctx.Disposing.Connect(() => {
    disposed = true
    active = false
    generation++
    createPending = undefined
    if (embed) {
      Embeds.Close(embed)
    }
    embed = undefined
  })
})
