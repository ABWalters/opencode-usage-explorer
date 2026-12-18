/**
 * GL · Loading ideas for GA, themed on tokens and agents. Each is CSS keyframes over a fixed Solid
 * tree (no timers), except Scramble, which is the plugin's existing hero loader. Every animation
 * stops under prefers-reduced-motion and leaves a still, dimmed shape. Prefix ld-.
 */
import { createSignal, For, type JSX, onCleanup } from "solid-js"
import { PixelDigits } from "@ue/src/gui/states/pixel-digits.tsx"
import { AGENTS } from "../fixtures/cast.ts"
import { agentColor, Panel, Pill } from "./shared.tsx"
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

/** A 7×7 pixel agent: antenna, head with two eyes, arms, body and two leg frames. */
const BOT = ["0001000", "0111110", "0101010", "0111110", "1011101", "0011100"]
const LEGS = [
  ["0010100", "0010100"],
  ["0100010", "0000000"],
]
const px = (rows: string[], dy = 0) =>
  rows.flatMap((row, y) =>
    [...row].flatMap((on, x) => (on === "1" ? [{ x, y: y + dy }] : [])),
  )

export function PixelBot(props: { class?: string }) {
  return (
    <svg
      class={`ld-bot ${props.class ?? ""}`}
      viewBox="0 -3 7 11"
      shape-rendering="crispEdges"
      aria-hidden="true"
    >
      <rect class="ld-bot-token" x="2.5" y="-3" width="2" height="2" />
      <For each={px(BOT)}>{(p) => <rect x={p.x} y={p.y} width="1" height="1" />}</For>
      <For each={LEGS}>
        {(frame, i) => (
          <g class="ld-bot-legs" data-frame={i()}>
            <For each={px(frame, 6)}>{(p) => <rect x={p.x} y={p.y} width="1" height="1" />}</For>
          </g>
        )}
      </For>
    </svg>
  )
}

/** GL3 · Bar-building bot: a pixel agent walks the baseline and each day's bar rises as it passes. */
export function BotBuild(props: { height: number }) {
  return (
    <div
      class="ld-build"
      role="status"
      aria-label="Loading usage"
      style={css({ "--h": `${props.height}px` })}
    >
      <For each={SHAPE}>
        {(n, c) => (
          <span class="ld-build-col">
            <i style={css({ "--c": c(), height: `${(n / 8) * 100}%` })} />
          </span>
        )}
      </For>
      <span class="ld-build-walk">
        <PixelBot />
      </span>
    </div>
  )
}

/** Token widths in ch, like a tokenizer view of a session title, then the number on the right. */
const ROWS = [
  [5, 3, 6, 4],
  [4, 7, 3],
  [6, 2, 5, 3, 4],
  [3, 5, 6],
  [7, 4, 3],
]

/** GL4 · Tokenizer shimmer: table rows as tinted token chips, a wave of light running through. */
export function TokenRows(props: { rows?: number }) {
  return (
    <div class="ld-rows" role="status" aria-label="Loading rows">
      <For each={ROWS.slice(0, props.rows ?? ROWS.length)}>
        {(row, r) => (
          <div class="ld-row">
            <span class="ld-row-toks">
              <For each={row}>
                {(w, i) => (
                  <i
                    class="ld-chip"
                    data-t={(r() + i()) % 3}
                    style={css({ width: `${w}ch`, "--d": r() + i() })}
                  />
                )}
              </For>
            </span>
            <i class="ld-chip ld-chip-num" data-t={r() % 3} style={css({ "--d": r() + 6 })} />
          </div>
        )}
      </For>
    </div>
  )
}

/** GL5 · Agent relay: the four agents pass a token down the line, each hopping as it catches. */
export function AgentRelay(props: { text: string }) {
  return (
    <span class="ld-relay" role="status" aria-label={props.text}>
      <span class="ld-relay-line">
        <For each={AGENTS}>
          {(a, i) => (
            <i class="ld-relay-dot" style={css({ background: agentColor(a), "--i": i() })} />
          )}
        </For>
        <b class="ld-relay-token" />
      </span>
      <span class="tu-dim">{props.text}</span>
    </span>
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
  bot: () => (
    <Stage>
      <BotBuild height={150} />
    </Stage>
  ),
  tokenizer: () => (
    <Stage>
      <TokenRows />
    </Stage>
  ),
  relay: () => (
    <Stage>
      <div class="ld-center ld-old">
        <PixelDigits value="37.0M" label="Previous total" />
      </div>
      <div class="ld-center">
        <AgentRelay text="Counting 3 – 9 Dec" />
      </div>
    </Stage>
  ),
}
