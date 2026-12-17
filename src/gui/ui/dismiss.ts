import { onCleanup } from "solid-js"

/**
 * Closes a popup on Escape (while `isOpen`) or on a pointer press outside `root`. `close` gets
 * `true` for Escape, so the caller can return focus to the control that opened the popup.
 */
export function dismissible(
  root: () => Element | undefined,
  isOpen: () => boolean,
  close: (byEscape: boolean) => void,
) {
  const away = (e: Event) => {
    const el = root()
    if (el && !e.composedPath().includes(el)) {
      close(false)
    }
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape" && isOpen()) {
      close(true)
    }
  }
  document.addEventListener("pointerdown", away)
  document.addEventListener("keydown", key)
  onCleanup(() => {
    document.removeEventListener("pointerdown", away)
    document.removeEventListener("keydown", key)
  })
}
