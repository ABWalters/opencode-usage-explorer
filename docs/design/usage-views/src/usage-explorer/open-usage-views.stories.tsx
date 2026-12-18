import { frame, page, row, section } from "@abwalters/storyboard/solid"
import { BuiltPanel } from "./built.tsx"
import { LAST_7, PREV_7 } from "./fixtures/cast.ts"
import { Ledger } from "./open-usage-views/ledger.tsx"
import { Lens } from "./open-usage-views/lens.tsx"
import { IDEAS } from "./open-usage-views/loading.tsx"
import { Matrix } from "./open-usage-views/matrix.tsx"
import { Overview } from "./open-usage-views/overview.tsx"
import { Round2 } from "./open-usage-views/round2.tsx"

/** The Desktop side pane's default width for a wide panel; the narrow frame is its usual minimum. */
const PANEL: [number, number] = [800, 900]
const NARROW: [number, number] = [420, 900]
const IDEA: [number, number] = [400, 290]
/** Round 2 frames run taller: chart, donut and two tables. */
const TALL: [number, number] = [800, 1180]
const TALL_NARROW: [number, number] = [420, 1380]
/** Final frames: the agreed end state. */
const FINAL: [number, number] = [800, 1120]
const FINAL_SESSION: [number, number] = [800, 1480]
const FINAL_NARROW: [number, number] = [420, 1120]

export default page(
  "Usage Explorer/Open · Usage views by agent, model and session",
  section(
    "Built today",
    { id: "built", size: PANEL },
    frame(() => <BuiltPanel />, { id: "k0", title: "K0 · Totals as built" }),
  ),
  section(
    "Final · Agreed end state",
    { id: "final", size: FINAL },
    row(
      {},
      frame(() => <Round2 view="Model" range={LAST_7} metric="tokens" donut />, {
        id: "f1",
        title: "F1 · Model view, whole period (default)",
      }),
      frame(() => <Round2 view="Model" range={LAST_7} metric="tokens" donut day={6} hover={1} />, {
        id: "f2",
        title: "F2 · Wed selected, hovering Fri",
      }),
      frame(
        () => <Round2 view="Model" range={LAST_7} metric="cost" donut day={6} focus="a:explore" />,
        { id: "f3", title: "F3 · Wed selected, explore focused" },
      ),
      frame(
        () => (
          <Round2 view="Model" range={PREV_7} shown={LAST_7} metric="tokens" donut stepped loading />
        ),
        { id: "f7", title: "F7 · Loading: period stepped back (GL1)" },
      ),
    ),
    row(
      {},
      frame(() => <Round2 view="Session" range={LAST_7} metric="cost" hover={0} />, {
        id: "f4",
        title: "F4 · Session view, whole period, hovering Thu",
      }),
      frame(
        () => <Round2 view="Session" range={LAST_7} metric="cost" day={6} session="ses_23" />,
        { id: "f5", title: "F5 · Session view, Wed selected, one session open", size: FINAL_SESSION },
      ),
      frame(() => <Round2 view="Model" range={LAST_7} metric="tokens" donut day={6} />, {
        id: "f6",
        title: "F6 · Narrow 420 px, Wed selected",
        size: FINAL_NARROW,
      }),
    ),
  ),
  section(
    "Round 2 · After review of the built lens",
    { id: "round2", size: TALL },
    row(
      {},
      frame(() => <Round2 view="Model" range={LAST_7} metric="tokens" hover={0} />, {
        id: "r1",
        title: "R1 · Model view, whole period, hovering Thu",
      }),
      frame(() => <Round2 view="Model" range={LAST_7} metric="tokens" day={0} />, {
        id: "r2",
        title: "R2 · Model view, Thu selected: donut, tables for that day",
      }),
      frame(() => <Round2 view="Model" range={LAST_7} metric="cost" focus="a:explore" />, {
        id: "r3",
        title: "R3 · Recommended: no Agent group, agent table focuses (explore)",
      }),
      frame(
        () => (
          <Round2 view="Agent" groups={3} range={LAST_7} metric="cost" day={0} />
        ),
        { id: "r3b", title: "R3b · Alternative: Agent group kept (agents lead, chart by agent)" },
      ),
    ),
    row(
      {},
      frame(() => <Round2 view="Session" range={LAST_7} metric="cost" session="ses_12" />, {
        id: "r4",
        title: "R4 · Session view: block map, one session open",
      }),
      frame(() => <Round2 view="Session" range={LAST_7} metric="cost" day={1} cap={8} session="ses_16" />, {
        id: "r5",
        title: "R5 · Session view, Fri selected: that day's sessions",
      }),
      frame(() => <Round2 view="Model" range={LAST_7} metric="tokens" day={0} />, {
        id: "r6",
        title: "R6 · Narrow 420 px, Thu selected",
        size: TALL_NARROW,
      }),
      frame(
        () => <Round2 view="Model" range={PREV_7} shown={LAST_7} metric="tokens" stepped loading />,
        { id: "r7", title: "R7 · Loading: period stepped back (GL1 token stack)" },
      ),
    ),
  ),
  section(
    "Round 1 · GA · Group-by lens, refined",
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
      frame(IDEAS.bot, {
        id: "gl3",
        title: "GL3 · Bar-building bot: a pixel agent walks by, bars rise behind it",
      }),
      frame(IDEAS.tokenizer, {
        id: "gl4",
        title: "GL4 · Tokenizer shimmer: rows as tinted token chips, a wave runs through",
      }),
      frame(IDEAS.relay, {
        id: "gl5",
        title: "GL5 · Agent relay: the four agents pass a token down the line",
      }),
    ),
  ),
  section(
    "Not picked · OV · Overview with cross-filter",
    { id: "overview", size: PANEL },
    row(
      {},
      frame(() => <Overview range={LAST_7} metric="tokens" />, {
        id: "ov1",
        title: "OV1 · Everything at once",
      }),
      frame(() => <Overview range={LAST_7} metric="cost" agent="explore" />, {
        id: "ov2",
        title: "OV2 · Filtered to the explore agent",
      }),
    ),
  ),
  section(
    "Not picked · MX · Agent × model matrix",
    { id: "matrix", size: PANEL },
    row(
      {},
      frame(() => <Matrix range={LAST_7} metric="tokens" />, {
        id: "mx1",
        title: "MX1 · Grid with per-day strips",
      }),
      frame(() => <Matrix range={LAST_7} metric="cost" cell={["explore", 3]} />, {
        id: "mx2",
        title: "MX2 · One cell selected",
      }),
    ),
  ),
  section(
    "Not picked · LG · Day ledger",
    { id: "ledger", size: PANEL },
    row(
      {},
      frame(() => <Ledger range={LAST_7} metric="cost" />, {
        id: "lg1",
        title: "LG1 · Newest days first",
      }),
      frame(
        () => (
          <Ledger range={LAST_7} metric="cost" from={4} count={3} loadingNext="Tue 9 Dec" />
        ),
        { id: "lg2", title: "LG2 · Scrolled to the end, earlier days loading" },
      ),
    ),
  ),
)
