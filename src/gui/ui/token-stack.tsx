import { For } from "solid-js"

/** Token blocks a column stacks: a fixed, uneven shape, not data. */
const heights = (columns: number) =>
  Array.from({ length: columns }, (_, i) => 3 + ((i * 5 + 2) % 7))

/**
 * The loading animation over the chart's bar area: token blocks fall into each column and stack
 * into bars, then clear. Plain CSS keyframes, no timers; with reduced motion it is a still,
 * dimmed stack (see token-stack.css).
 */
export function TokenStack(props: { columns: number; label: string }) {
  return (
    <div class="tu-tokens" role="status" aria-label={props.label} style={{ "--n": props.columns }}>
      <For each={heights(props.columns)}>
        {(blocks, c) => (
          <span class="tu-tokens-col">
            <For each={Array.from({ length: blocks }, (_, r) => r)}>
              {(r) => <i style={{ "--c": c(), "--r": r }} />}
            </For>
          </span>
        )}
      </For>
    </div>
  )
}
