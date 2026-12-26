import { createSignal, createUniqueId, onCleanup, onMount, Show } from "solid-js"
import type { JSX } from "solid-js"
import type { ApiPricingResult } from "../../wire/api-pricing.ts"
import { usd } from "../../model/format.ts"
import { isNode } from "./is-node.ts"
import { AGENT_HINT } from "../copy/group.ts"

export type PricingStatus = "loading" | "unavailable" | "not-applicable" | undefined

function InfoButton(props: {
  label: string
  id: string
  busy?: boolean
  warning?: boolean
  align?: "left" | "center" | "right"
  children: JSX.Element
}) {
  const [open, setOpen] = createSignal(false)
  const popupId = createUniqueId()
  let root!: HTMLSpanElement
  let button!: HTMLButtonElement
  const outside = (event: PointerEvent) => {
    const target = event.target
    if (!(isNode(target) && root.contains(target))) {
      setOpen(false)
    }
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open()) {
      event.stopPropagation()
      setOpen(false)
      button.focus()
    }
  }
  onMount(() => document.addEventListener("pointerdown", outside))
  onCleanup(() => document.removeEventListener("pointerdown", outside))
  return (
    <span
      class="tu-info"
      ref={root}
      data-align={props.align ?? "left"}
      onKeyDown={onKey}
      onFocusOut={(event) => {
        const next = event.relatedTarget
        if (!(isNode(next) && root.contains(next))) {
          setOpen(false)
        }
      }}
    >
      <button
        ref={button}
        type="button"
        class="tu-info-button"
        aria-label={props.label}
        aria-controls={popupId}
        aria-expanded={open()}
        title={props.label}
        data-loading={props.busy || undefined}
        data-warning={props.warning || undefined}
        data-info-id={props.id}
        onClick={() => setOpen(!open())}
      >
        <svg
          viewBox="0 0 16 16"
          width="14"
          height="14"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
        >
          <Show
            when={props.warning}
            fallback={
              <>
                <circle cx="8" cy="8" r="6.1" />
                <path d="M8 7.3v3.4M8 5h.01" />
              </>
            }
          >
            <path d="M7.1 2.7a1 1 0 0 1 1.8 0l5.5 9.6a1 1 0 0 1-.9 1.5h-11a1 1 0 0 1-.9-1.5Z" />
            <path d="M8 6.1v3.3M8 11.6h.01" />
          </Show>
        </svg>
      </button>
      <span
        id={popupId}
        class="tu-info-pop"
        role="region"
        aria-label={props.label}
        data-open={open() || undefined}
        data-align={props.align ?? "left"}
        hidden={!open()}
      >
        {props.children}
      </span>
    </span>
  )
}

const money = (amount: number) => (amount > 0 && amount < 0.01 ? "< $0.01" : usd(amount))

export function CostInfo(props: {
  scope: "hero" | "column"
  recorded: number
  pricing?: ApiPricingResult
  status?: PricingStatus
  enabled: boolean
}) {
  const pricing = () => props.pricing
  const partial = () => (pricing()?.unpriced ?? 0) + (pricing()?.unknownRoute ?? 0) > 0
  const available = () => props.enabled && !props.status
  const hasEstimate = () => (pricing()?.priced ?? 0) > 0
  const estimate = () => (pricing()?.priced ? (pricing()?.cost ?? 0) : 0)
  const warning = () => props.scope === "hero" && props.status === "unavailable"
  const label = () => {
    if (props.status === "loading") {
      return `Estimating from API rates: Cost ${props.scope} details`
    }
    if (props.status === "not-applicable") {
      return `No eligible usage: Cost ${props.scope} details`
    }
    return warning() ? "API rates unavailable: Cost details" : `About the Cost ${props.scope}`
  }
  const heading = () => {
    if (props.status === "loading") {
      return "Estimating from API rates…"
    }
    if (props.status === "not-applicable") {
      return "No eligible usage in this scope"
    }
    return warning() ? "API rates unavailable" : "Cost"
  }
  const explanation = () => {
    if (props.status === "loading") {
      return "Showing recorded costs until rates are ready."
    }
    if (props.status === "not-applicable") {
      return "Showing recorded costs. There is no usage to price in this scope."
    }
    if (warning()) {
      return "The rate catalog could not be fetched. Showing recorded costs only."
    }
    if (props.enabled && hasEstimate()) {
      return "Includes estimated costs based on API rates."
    }
    if (props.enabled) {
      return "No usable API estimate is available for this scope."
    }
    return "API pricing is off. Only recorded costs are shown."
  }
  return (
    <InfoButton
      label={label()}
      id={`cost-${props.scope}-info`}
      busy={props.status === "loading"}
      warning={warning()}
      align={props.scope === "hero" ? "center" : "right"}
    >
      <strong>{heading()}</strong>
      <span>{explanation()}</span>
      <span class="tu-info-kv">
        Recorded cost <b>{money(props.recorded)}</b>
      </span>
      <Show when={available()}>
        <span class="tu-info-kv">
          Estimated at API rates <b>{hasEstimate() ? money(estimate()) : "Unavailable"}</b>
        </span>
        <span>* includes verified subscription usage priced at API rates, not a charge.</span>
        <Show when={hasEstimate()}>
          <span>
            May be low. OpenCode records no OpenAI cache-write tokens, and GPT-5.6 and newer models
            charge for cache writes.
          </span>
        </Show>
        <Show when={partial()}>
          <span>Partial total. Unpriced or unverified usage is excluded.</span>
        </Show>
        <Show when={pricing()?.stale && pricing()?.fetchedAt}>
          <span>
            Using stale rates fetched {new Date(pricing()?.fetchedAt ?? "").toLocaleDateString()}.
          </span>
        </Show>
      </Show>
      <Show when={props.scope === "column"}>
        <span>
          In Cost mode, rank and share use the displayed amounts. The daily chart and By agent still
          use recorded cost.
        </span>
      </Show>
    </InfoButton>
  )
}

export function AgentInfo() {
  return (
    <InfoButton label="About By agent" id="agent-info">
      <strong>By agent</strong>
      <span>{AGENT_HINT}.</span>
      <span>Costs in this table are recorded costs only.</span>
    </InfoButton>
  )
}
