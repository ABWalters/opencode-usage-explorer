import type { Machine } from "../../fleet/types.ts"
import { RetryButton } from "../ui/retry.tsx"

/** The whole Totals view failed to load: a status line with a refresh button. */
export function LoadError(props: { message: string; retry: () => void }) {
  return (
    <div class="tu-status" role="status">
      <span>Couldn't load usage: {props.message}</span>
      <RetryButton label="Refresh" onClick={props.retry} />
    </div>
  )
}

/** The range holds no usage at all. */
export function EmptyRange(props: { name: string }) {
  return <p class="tu-dim tu-empty">No usage · {props.name}</p>
}

/** The selected machine is offline: nothing is loaded from it until it answers again. */
export function OfflineNotice(props: { machine: Machine; retry: () => void }) {
  const reason = () => (props.machine.reason ? `: ${props.machine.reason}` : "")
  return (
    <div class="tu-status" role="status">
      <span>
        {props.machine.name} is offline{reason()}
      </span>
      <RetryButton onClick={props.retry} />
    </div>
  )
}
