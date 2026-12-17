/**
 * GL1 and GL2 · Loading ideas for GA, themed on tokens. Each is CSS keyframes over a fixed Solid
 * tree (no timers), except Scramble, which is the plugin's existing hero loader. Every animation
 * stops under prefers-reduced-motion and leaves a still, dimmed shape. Prefix ld-.
 */
import { createSignal, For, type JSX, onCleanup } from "solid-js"
import { PixelDigits } from "@ue/src/gui/states/pixel-digits.tsx"
import { Panel, Pill } from "./shared.tsx"
import "./loading.css"

const css = (o: Record<string, string | number>) => o as JSX.CSSProperties
/** A loading shape, not data: how many token blocks each day column stacks. */
const SHAPE = [4, 6, 3, 7, 5, 4, 8]

/** GL1 · Token stack: token blocks fall into each day column and stack into bars, then clear. */
export function TokenStack(props: { height: number; shape?: number[]; label?: string }) {
  const shape = () => props.shape ?? SHAPE
  return (
    <div
      class="ld-stack"
      role="status"
      aria-label={props.label ?? "Loading usage"}
      style={css({ "--h": `${props.height}px` })}
    >
      <For each={shape()}>
        {(n, c) => (
          <span class="ld-stack-col">
            <For each={Array.from({ length: n }, (_, r) => r)}>
              {(r) => <i class="ld-tok" style={css({ "--c": c(), "--r": r })} />}
            </For>
          </span>
        )}
      </For>
    </div>
  )
}

/** GL2 · Token odometer: each digit of the hero rolls like a meter, faster to the right. */
export function Odometer(props: { pattern: string }) {
  const digits = "0123456789".split("")
  let roll = 0
  return (
    <div class="ld-odo" role="status" aria-label="Loading total">
      <For each={props.pattern.split("")}>
        {(ch) => {
          if (ch !== "#") return <PixelDigits value={ch} label="" />
          const k = roll++
          return (
            <span class="ld-odo-win">
              <span class="ld-odo-reel" style={css({ "--k": k })}>
                <For each={[...digits, "0"]}>{(d) => <PixelDigits value={d} label="" />}</For>
              </span>
            </span>
          )
        }}
      </For>
    </div>
  )
}

const still = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
const digit = () => String(Math.floor(Math.random() * 10))

/** The plugin's hero loader as built: pixels that keep changing, like a departure board. */
export function Scramble(props: { cost?: boolean }) {
  const next = () => (props.cost ? `$${digit()}${digit()}.${digit()}` : `${digit()}${digit()}.${digit()}M`)
  const [v, setV] = createSignal(next())
  if (!still()) {
    const t = setInterval(() => setV(next()), 85)
    onCleanup(() => clearInterval(t))
  }
  return (
    <span class="ld-scramble">
      <PixelDigits value={v()} label="Loading" />
    </span>
  )
}

/** A compact stage for one idea: the period pill being loaded, then the idea in place. */
export function Stage(props: { children: JSX.Element }) {
  return (
    <Panel class="ld-stage">
      <div class="ld-stage-pill">
        <Pill name="7 days" dates="3 – 9 Dec" back fwd />
      </div>
      {props.children}
    </Panel>
  )
}

export const IDEAS = {
  stack: () => (
    <Stage>
      <TokenStack height={150} />
    </Stage>
  ),
  odometer: () => (
    <Stage>
      <div class="ld-center">
        <Odometer pattern="##.#M" />
      </div>
    </Stage>
  ),
}
