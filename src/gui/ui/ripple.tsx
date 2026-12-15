import { For, type JSX } from "solid-js"

/** A grid of cells lighting up in a diagonal wave, the heatmap's own shape. The one placeholder every view uses. */
export function RippleGrid(props: { cols: number; rows: number; label: string; class?: string }) {
  const cells = () => Array.from({ length: props.cols * props.rows }, (_, k) => k)
  return (
    <div
      class={props.class ?? "tu-ripple"}
      role="status"
      aria-label={props.label}
      style={{ "--cols": props.cols, "--rows": props.rows } as JSX.CSSProperties}
    >
      <For each={cells()}>
        {(k) => (
          <i
            class="tu-cell"
            data-ripple
            style={
              { "--c": Math.floor(k / props.rows), "--r": k % props.rows } as JSX.CSSProperties
            }
          />
        )}
      </For>
    </div>
  )
}
