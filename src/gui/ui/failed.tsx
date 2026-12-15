import { RetryButton } from "./retry.tsx"

/**
 * A load or refresh that failed: the label names what, then the message and a Retry. Over data
 * already on screen the label is "Refresh failed", and the data stays.
 */
export function FailedNotice(props: { label: string; message: string; retry: () => void }) {
  return (
    <p class="tu-dim tu-refresh-error">
      {props.label}: {props.message} <RetryButton onClick={props.retry} />
    </p>
  )
}
