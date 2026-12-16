import { Show } from "solid-js"
import type { JSX } from "solid-js"
import { FailedNotice } from "./failed.tsx"
import { RippleGrid } from "./ripple.tsx"

/**
 * One loading ladder for a view. Once `ready`, the children show. Until then: a failed load shows
 * its notice with a Retry, a slow load shows the ripple placeholder, and a fast one shows nothing.
 */
export function Async(props: {
  ready: boolean
  /** The load's error message, when it failed. */
  error?: string
  /** True once the load is slow enough to show the placeholder. */
  skeleton: boolean
  /** Columns and rows of the placeholder, so it keeps the real view's shape. */
  cols: number
  rows: number
  /** What the placeholder says to a screen reader, e.g. "Loading sessions". */
  loading: string
  /** The failed notice's label, e.g. "Couldn't load sessions". */
  failed: string
  retry: () => void
  children: JSX.Element
}) {
  return (
    <Show
      when={props.ready}
      fallback={
        <Show
          when={props.error}
          fallback={
            <Show when={props.skeleton}>
              <RippleGrid cols={props.cols} rows={props.rows} label={props.loading} />
            </Show>
          }
        >
          {(message) => (
            <FailedNotice label={props.failed} message={message()} retry={props.retry} />
          )}
        </Show>
      }
    >
      {props.children}
    </Show>
  )
}
