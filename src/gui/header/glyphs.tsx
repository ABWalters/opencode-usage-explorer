// The two unit symbols of the unit toggle: a dollar for cost, four token blocks for tokens.
export const DollarGlyph = () => (
  <span class="tu-dollar" aria-hidden="true">
    $
  </span>
)

/** Three outlined blocks and one filled: the units a model reads, as chunks. */
export const TokenGlyph = () => (
  <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" class="tu-tokens">
    <g fill="none" stroke="currentColor" stroke-width="1.4">
      <rect x="1.5" y="1.5" width="4" height="4" rx="1.1" />
      <rect x="8.5" y="1.5" width="4" height="4" rx="1.1" />
      <rect x="1.5" y="8.5" width="4" height="4" rx="1.1" />
    </g>
    <rect x="8.5" y="8.5" width="4" height="4" rx="1.1" fill="currentColor" />
  </svg>
)
