// The header's small glyphs: the two unit symbols of the unit toggle (a dollar for cost, four token
// blocks for tokens), and the period pill's caret and the period menu's tick.
export const DollarGlyph = () => (
  <span class="tu-dollar" aria-hidden="true">
    $
  </span>
)

/** Three outlined blocks and one filled: the units a model reads, as chunks. */
export const TokenGlyph = () => (
  <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" class="tu-token-glyph">
    <g fill="none" stroke="currentColor" stroke-width="1.4">
      <rect x="1.5" y="1.5" width="4" height="4" rx="1.1" />
      <rect x="8.5" y="1.5" width="4" height="4" rx="1.1" />
      <rect x="1.5" y="8.5" width="4" height="4" rx="1.1" />
    </g>
    <rect x="8.5" y="8.5" width="4" height="4" rx="1.1" fill="currentColor" />
  </svg>
)

/** The caret that opens the period menu. */
export const Caret = () => (
  <svg class="tu-pp-caret" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
    <path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" />
  </svg>
)

/** The tick on the period menu's chosen row. */
export const Check = () => (
  <svg class="tu-pp-check" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
    <path d="M2.5 6.5l2.5 2.5 4.5-5.5" fill="none" stroke="currentColor" stroke-width="1.6" />
  </svg>
)
