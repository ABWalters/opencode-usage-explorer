import { frame, page, row, section } from "@abwalters/storyboard/solid"
import { LAST_7, PREV_7 } from "./fixtures/cast.ts"
import { Lens } from "./open-usage-views/lens.tsx"
import { IDEAS } from "./open-usage-views/loading.tsx"

/** The Desktop side pane's default width for a wide panel; the narrow frame is its usual minimum. */
const PANEL: [number, number] = [800, 900]
const NARROW: [number, number] = [420, 900]
const IDEA: [number, number] = [400, 290]

export default page(
  "Usage Explorer/Open · Usage views by agent, model and session",
  section(
    "GA · Group-by lens, refined (picked)",
    { id: "refined", size: PANEL },
    row(
      {},
      frame(() => <Lens group="Agent" range={LAST_7} metric="tokens" />, {
        id: "ga1",
        title: "GA1 · Group by agent, last 7 days",
      }),
      frame(() => <Lens group="Model" range={LAST_7} metric="tokens" />, {
        id: "ga2",
        title: "GA2 · Group by model, last 7 days",
      }),
      frame(() => <Lens group="Session" range={LAST_7} metric="cost" session="ses_12" />, {
        id: "ga3",
        title: "GA3 · Group by session, one selected",
      }),
    ),
    row(
      {},
      frame(() => <Lens group="Agent" range={LAST_7} metric="tokens" menu />, {
        id: "ga4",
        title: "GA4 · Period menu open",
      }),
      frame(() => <Lens group="Model" range={PREV_7} metric="tokens" stepped />, {
        id: "ga5",
        title: "GA5 · Stepped back 7 days, Back to now",
      }),
      frame(() => <Lens group="Agent" range={LAST_7} metric="cost" focus="explore" />, {
        id: "ga6",
        title: "GA6 · Agent explore focused, share chip",
      }),
    ),
    row(
      {},
      frame(
        () => (
          <Lens group="Agent" range={PREV_7} shown={LAST_7} metric="tokens" stepped loading="step" />
        ),
        { id: "ga7", title: "GA7 · Loading a step (token stack)" },
      ),
      frame(() => <Lens group="Agent" range={LAST_7} metric="tokens" loading="first" />, {
        id: "ga8",
        title: "GA8 · First load (token stack)",
      }),
      frame(() => <Lens group="Agent" range={LAST_7} metric="tokens" focus="build" />, {
        id: "ga9",
        title: "GA9 · Narrow pane, build focused",
        size: NARROW,
      }),
    ),
  ),
  section(
    "GL · Loading ideas for GA (tokens and agents)",
    { id: "loading", size: IDEA },
    row(
      {},
      frame(IDEAS.stack, {
        id: "gl1",
        title: "GL1 · Token stack: tokens fall into each day and stack into bars (picked)",
      }),
      frame(IDEAS.odometer, {
        id: "gl2",
        title: "GL2 · Token odometer: hero digits roll like a meter",
      }),
    ),
  ),
)
