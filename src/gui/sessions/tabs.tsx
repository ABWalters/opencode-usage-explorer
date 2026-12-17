import { For } from "solid-js"
import { tabAfterKey } from "../../model/detail-tabs.ts"
import type { DetailTab, TabState } from "../../model/detail-tabs.ts"
import { emptyTabTitle, TAB_LABEL } from "../copy/tabs.ts"

type Props = {
  tabs: Array<TabState>
  active: DetailTab
  /** Tabs and panel ids are `${idBase}-tab-${id}` and `${idBase}-panel`. */
  idBase: string
  onPick: (tab: DetailTab) => void
}

/** The session detail's segmented tab control: arrow keys move between tabs that have data. */
export function DetailTabs(props: Props) {
  const tabId = (id: DetailTab) => `${props.idBase}-tab-${id}`
  const onKeyDown = (e: KeyboardEvent) => {
    const next = tabAfterKey(props.tabs, props.active, e.key)
    if (!next) {
      return
    }
    e.preventDefault()
    props.onPick(next)
    document.getElementById(tabId(next))?.focus()
  }
  return (
    <div
      class="tu-seg tu-tabs"
      role="tablist"
      aria-label="Session detail"
      style={{
        "--n": props.tabs.length,
        "--i": props.tabs.findIndex((t) => t.id === props.active),
      }}
      onKeyDown={onKeyDown}
    >
      <For each={props.tabs}>
        {(t) => (
          <button
            type="button"
            role="tab"
            id={tabId(t.id)}
            aria-selected={t.id === props.active}
            aria-controls={`${props.idBase}-panel`}
            tabindex={t.id === props.active ? 0 : -1}
            disabled={!t.enabled}
            title={t.enabled ? undefined : emptyTabTitle(t.id)}
            onClick={() => props.onPick(t.id)}
          >
            {TAB_LABEL[t.id]}
          </button>
        )}
      </For>
    </div>
  )
}
