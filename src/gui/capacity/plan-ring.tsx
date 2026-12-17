import { createSignal, Show } from "solid-js"
import { readingOf } from "../../model/ring.ts"
import type { Limits } from "../state/use-capacity.ts"
import { dismissible } from "../ui/dismiss.ts"
import { LimitsMenu, LimitsTip, MENU_ID } from "./limits-card.tsx"
import { Ring } from "./ring.tsx"

/**
 * The plan limits ring with its tooltip (hover or focus) and its popover (click; Escape or a click
 * outside closes it, and focus goes back to the ring).
 */
export function PlanRing(props: { limits: Limits }) {
  const [tip, setTip] = createSignal(false)
  const [menu, setMenu] = createSignal(false)
  let root: HTMLDivElement | undefined
  const close = (byEscape: boolean) => {
    setMenu(false)
    if (byEscape) {
      root?.querySelector<HTMLElement>(".tu-ring")?.focus()
    }
  }
  dismissible(() => root, menu, close)
  const l = () => props.limits
  return (
    <div class="tu-ringwrap" ref={root}>
      <Ring
        reading={readingOf(l().providers(), l().stale())}
        open={menu()}
        popupId={MENU_ID}
        onPointerEnter={() => setTip(true)}
        onPointerLeave={() => setTip(false)}
        onFocus={() => setTip(true)}
        onBlur={() => setTip(false)}
        onClick={() => {
          setMenu(!menu())
          if (menu()) {
            queueMicrotask(() => root?.querySelector<HTMLElement>(".tu-pop")?.focus())
          }
        }}
        aria-describedby={tip() && !menu() ? "tu-tip" : undefined}
      />
      <Show when={l().providers()}>
        {(providers) => (
          <>
            <Show when={menu()}>
              <LimitsMenu limits={l()} providers={providers()} />
            </Show>
            <Show when={tip() && !menu()}>
              <LimitsTip limits={l()} providers={providers()} />
            </Show>
          </>
        )}
      </Show>
    </div>
  )
}
