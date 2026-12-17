import type { Limits } from "../state/use-capacity.ts"
import { ago, REFRESH_LABEL, staleText, UPDATING, updatedText } from "../copy/capacity.ts"
import { RefreshIcon } from "./icons.tsx"

/** Age of the numbers, or why they are old, and the only way to read again while the view is open. */
export function Refresh(props: { limits: Limits }) {
  const text = () => {
    const l = props.limits
    const age = () => ago(l.now() - (l.readAt() ?? l.now()))
    if (l.busy()) {
      return UPDATING
    }
    if (l.stale()) {
      return staleText(age())
    }
    return l.readAt() === undefined ? "" : updatedText(age())
  }
  return (
    <span class="cap-refresh" data-stale={props.limits.stale() || undefined}>
      <span>{text()}</span>
      <button
        type="button"
        aria-label={REFRESH_LABEL}
        title={REFRESH_LABEL}
        disabled={props.limits.busy()}
        onClick={() => props.limits.refresh()}
      >
        <RefreshIcon />
      </button>
    </span>
  )
}
