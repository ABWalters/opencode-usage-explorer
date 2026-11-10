/** Model colours by index in the Totals model list (largest first, so the order is stable). `--tu-m0…7` are set in src/gui/styles/tokens.css and follow the theme. */
export function modelColor(index: number): string {
  return `var(--tu-m${index % 8})`
}
