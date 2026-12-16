import { Command, MenuItem, Panel, Plugin, Style } from "@opencode/plugin/gui"
import type { PanelTab } from "@opencode/plugin/gui"
import { createEffect, createSignal, onCleanup } from "solid-js"
import { TokenUsageRPC } from "./src/wire/contract.ts"
import { createFleet } from "./src/fleet/fleet.ts"
import { fromHost, serversKey } from "./src/gui/host-servers.ts"
import { UsageView } from "./src/gui/panel.tsx"
import css from "./src/gui/styles/index.css?inline"
import { MINUTE } from "./src/shared/time.ts"

const REFRESH_MS = MINUTE

export default Plugin.define({
  i18n: {
    en: {
      "panel.title": "Token usage",
      "command.open": "Open token usage",
    },
  },
  setup(ctx) {
    const key = `${ctx.id}:usage`
    const api = createFleet(fromHost(ctx.servers, TokenUsageRPC))

    const open = () => {
      const session = ctx.sessions.current()
      if (session) {
        ctx.layout.toggle(key, session)
      } else {
        ctx.toast.show({ title: "Open a session to show token usage" })
      }
    }

    const tab: PanelTab = {
      id: "usage",
      get title() {
        return ctx.t("panel.title")
      },
      closable: "compact",
    }

    const [visible, setVisible] = createSignal(false)
    createEffect(() => {
      const session = ctx.sessions.current()
      setVisible(!!session && ctx.layout.state(key, session) === "visible")
    })
    onCleanup(() => setVisible(false))

    const mac = /(Mac|iPhone|iPad)/.test(navigator.platform)

    ctx.add(Style, css)
    ctx.add(Panel, {
      id: "usage",
      region: "side",
      wide: true,
      list: (input) => (input.open.includes("usage") ? [tab] : []),
      render: () => (
        <UsageView
          api={api}
          font={ctx.appearance.font("mono")}
          visible={visible}
          refreshMs={REFRESH_MS}
          refreshOn={() => serversKey(ctx.servers)}
        />
      ),
    })
    ctx.add(Command, (): Command => ({
      id: "open",
      title: ctx.t("command.open"),
      keywords: "token usage tokens cost models sessions spend",
      featured: true,
      bind: mac ? "ctrl+meta+u" : "ctrl+alt+u",
      editable: true as const,
      run: open,
    }))
    // A launcher row on the side panel's New tab page and + menu; the page lists it only while the Token usage tab is closed.
    ctx.add(MenuItem, (): MenuItem | undefined => {
      const session = ctx.sessions.current()
      if (!session) {
        return undefined
      }
      return {
        menu: "session.panel",
        id: "open",
        title: ctx.t("panel.title"),
        icon: "window-analytics",
        keybind: `${ctx.id}.open`,
        order: 26,
        opened: ctx.layout.state(key, session) !== "closed",
        run: () => ctx.layout.open(key, session),
      }
    })
  },
})
