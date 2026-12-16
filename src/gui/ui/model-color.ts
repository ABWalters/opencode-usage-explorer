/**
 * Model colours as CSS custom-property strings. GUI presentation only: the model never names
 * colours, so nothing under src/model or src/server imports this file.
 */

/** The fallback colour of a session or lane with no model. A defined token, never `var(--tu-m-1)`. */
const NO_MODEL = "var(--muted)"

/**
 * Model colours by index in the Totals model list (largest first, so the order is stable). `--tu-m0…7`
 * are set in src/gui/styles/tokens.css and follow the theme. A missing model (index -1) gets NO_MODEL.
 */
export function modelColor(index: number): string {
  return Number.isInteger(index) && index >= 0 ? `var(--tu-m${index % 8})` : NO_MODEL
}
