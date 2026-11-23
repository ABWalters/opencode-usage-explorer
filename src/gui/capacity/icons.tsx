const stroke = {
  fill: "none",
  stroke: "currentColor",
  "stroke-width": 1.5,
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
} as const

const PATHS = {
  near: "M8 2 15 14H1L8 2Zm0 4.5v3.5m0 1.6v.1",
  reached: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM4.5 8h7",
  stale: "M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3",
  error: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM8 7.2v4m0-6.4v.1",
} as const

/** The ring's urgency icon: a warning, a stop, a refresh arrow or an info mark. */
export function ToneIcon(props: { tone: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" class="cap-icon">
      <path d={PATHS[props.tone]} {...stroke} />
    </svg>
  )
}

export function RefreshIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path d={PATHS.stale} {...stroke} stroke-width={1.4} />
    </svg>
  )
}
