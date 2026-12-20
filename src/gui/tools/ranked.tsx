import { createMemo, createSignal, For, Show } from "solid-js"
import { fmtDayTime } from "../../model/dates.ts"
import { fmtMs } from "../../model/duration.ts"
import type { RankedTotals } from "../state/use-ranked.ts"
import { isSub } from "../../model/tools/types.ts"
import type { Call, SortKey } from "../../wire/tools.ts"
import type { ToolAgg } from "../../wire/tools.ts"
import { fmtCallTokens } from "../copy/tools.ts"
import { RANK_PAGE, useRanked } from "../state/use-ranked.ts"
import type { Ranking } from "../state/use-ranked.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { FailedNotice } from "../ui/failed.tsx"
import { CallMeta, CallName, FullCall } from "./call-line.tsx"
import { Bar } from "./parts.tsx"

/** The value a sort shows for a call, and the number its bar is drawn from. */
function valueFor(c: Call, sort: SortKey): { text: string; n: number } {
  if (sort === "largest") {
    return { text: fmtCallTokens(c), n: c.tok }
  }
  if (sort === "newest") {
    return { text: fmtDayTime(c.at).slice(-5), n: 0 }
  }
  return { text: fmtMs(c.ms), n: c.ms }
}

/** Every call on its own row, ranked by run time, size or recency, filtered by tool and group. */
export function Ranked(props: {
  tools: Array<ToolAgg>
  list: ListFn
  metric: "tokens" | "time" | "calls"
  tool?: string
  group?: string
  onScope: (tool?: string, group?: string) => void
  failedOnly: boolean
  onFailedOnly: (failed: boolean) => void
  onTotals: (totals: RankedTotals | undefined) => void
  onBack: () => void
}) {
  const sort = (): SortKey =>
    props.metric === "tokens" ? "largest" : props.metric === "time" ? "slowest" : "newest"
  const [open, setOpen] = createSignal<number | null>(null)
  const query = (): Ranking => ({
    sort: sort(),
    tool: props.tool,
    group: props.group,
    failedOnly: props.failedOnly,
  })
  const ranked = useRanked(props.list, query, props.onTotals)
  const names = () => props.tools.map((t) => t.tool).sort()
  const picked = createMemo(() => props.tools.find((t) => t.tool === props.tool))
  const top = () => ranked.calls()[0]
  const pickTool = (t: string) => {
    props.onScope(t || undefined, undefined)
    setOpen(null)
  }
  const pickGroup = (g: string) => {
    props.onScope(props.tool, g || undefined)
    setOpen(null)
  }
  return (
    <div class="tc-stack">
      <div class="tc-bar-row">
        <button type="button" class="tc-link" onClick={props.onBack}>
          ← Breakdown
        </button>
      </div>
      <div class="tc-filters">
        <select
          aria-label="Tool"
          value={props.tool ?? ""}
          onChange={(e) => pickTool(e.currentTarget.value)}
        >
          <option value="">All tools</option>
          <For each={names()}>{(t) => <option value={t}>{t}</option>}</For>
        </select>
        <Show when={(picked()?.groupTotal ?? 0) > 1}>
          <select
            aria-label="Group"
            value={props.group ?? ""}
            onChange={(e) => pickGroup(e.currentTarget.value)}
          >
            <option value="">All groups</option>
            <For each={(picked()?.groups ?? []).slice(0, 60)}>
              {(g) => <option value={g.group}>{g.group}</option>}
            </For>
          </select>
        </Show>
        <label class="tc-failed">
          <input
            type="checkbox"
            checked={props.failedOnly}
            onChange={(event) => {
              props.onFailedOnly(event.currentTarget.checked)
              setOpen(null)
            }}
          />
          Failed only
        </label>
      </div>
      <Show when={!props.tool}>
        <p class="tu-dim tc-foot">Subagents are left out: pick the subagent tool to rank them.</p>
      </Show>
      <ol class="tc-calls">
        <For each={ranked.calls()}>
          {(c, i) => {
            const v = () => valueFor(c, sort())
            return (
              <li>
                <button
                  type="button"
                  aria-expanded={open() === c.id}
                  onClick={() => setOpen(open() === c.id ? null : c.id)}
                >
                  <span class="tc-rank">{i() + 1}</span>
                  <CallName call={c} />
                  <b class="tc-v">{v().text}</b>
                  <Show when={sort() !== "newest" && top()}>
                    <Bar
                      part={v().n}
                      whole={valueFor(top(), sort()).n}
                      warn={sort() === "slowest" && c.status === "timeout"}
                      wall={isSub(c)}
                    />
                  </Show>
                  <Show when={sort() === "slowest"}>
                    <span class="tc-result-size">
                      {fmtCallTokens(c)} {isSub(c) ? "model tokens" : "result"}
                    </span>
                  </Show>
                  <CallMeta call={c} tag={props.tool ? c.group : `${c.tool} · ${c.group}`} />
                </button>
                <Show when={open() === c.id}>
                  <FullCall call={c} />
                </Show>
              </li>
            )
          }}
        </For>
      </ol>
      <Show when={ranked.error()}>
        {(message) => (
          <FailedNotice label="Couldn't load calls" message={message()} retry={ranked.retry} />
        )}
      </Show>
      <Show when={(ranked.total() ?? 0) > ranked.calls().length}>
        <button type="button" class="tc-link" onClick={ranked.more} disabled={ranked.loading()}>
          Show {Math.min(RANK_PAGE, (ranked.total() ?? 0) - ranked.calls().length)} more
        </button>
      </Show>
      <Show when={ranked.total() === 0}>
        <p class="tu-dim">No calls match.</p>
      </Show>
    </div>
  )
}
