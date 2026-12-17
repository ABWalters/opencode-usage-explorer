import { onCleanup } from "solid-js"

/** Reports the element's width in whole pixels whenever it changes, until the owner is disposed. */
export function observeWidth(el: Element, set: (px: number) => void) {
  const observer = new ResizeObserver(([e]) => {
    if (e && e.contentRect.width > 0) {
      set(Math.round(e.contentRect.width))
    }
  })
  observer.observe(el)
  onCleanup(() => observer.disconnect())
}
