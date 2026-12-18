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

/** How much ink an agent's colour carries, by index in the Totals agent list (largest first). */
const AGENT_INK = [84, 58, 36, 20]

/**
 * Agent colours are a ramp of the ink colour, darkest for the largest agent, so they never
 * compete with the model palette. Agents past the ramp share its lightest step.
 */
export function agentColor(index: number): string {
  const ink = AGENT_INK[Math.min(Math.max(index, 0), AGENT_INK.length - 1)]
  return `color-mix(in srgb, var(--ink) ${ink}%, var(--bg))`
}
