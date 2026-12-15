/** The one Retry control. It keeps the clear-link style wherever it sits. */
export function RetryButton(props: { label?: string; onClick: () => void }) {
  return (
    <button type="button" class="tu-retry" onClick={props.onClick}>
      {props.label ?? "Retry"}
    </button>
  )
}
