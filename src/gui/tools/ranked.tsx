import { createMemo, createSignal, For, Show } from "solid-js"
import { fmtDayTime } from "../../model/dates.ts"
import { callsHead, fmtCallTokens, fmtMs } from "../../model/tools/format.ts"
import { SORTS } from "../../model/tools/rank.ts"
import { type Call, isSub, type SortKey } from "../../model/tools/types.ts"
import type { ToolAgg } from "../../tool-types.ts"
import { RANK_PAGE, type Ranking, useRanked } from "../state/use-ranked.ts"
import type { ListFn } from "../state/use-tool-calls.ts"
import { FullCall, firstLine } from "./call-line.tsx"
import { Bar, Flag, Name, Seg } from "./parts.tsx"

/** The value a sort shows for a call, and the number its bar is drawn from. */
function valueFor(c: Call, sort: SortKey): { text: string; n: number } {
  if (sort === "largest") return { text: fmtCallTokens(c), n: c.tok }
  if (sort === "newest") return { text: fmtDayTime(c.at).slice(-5), n: 0 }
  return { text: fmtMs(c.ms), n: c.ms }
}

/** Every call on its own row, ranked by run time, size or recency, filtered by tool and group. */
export function Ranked(props: {
  tools: ToolAgg[]
  list: ListFn
  tool?: string
  group?: string
  onBack: () => void
}) {
  const [sort, setSort] = createSignal<SortKey>("slowest")
  const [tool, setTool] = createSignal(props.tool ?? "")
  const [group, setGroup] = createSignal(props.group ?? "")
  const [open, setOpen] = createSignal<number | null>(null)
  const query = (): Ranking => ({
    sort: sort(),
    tool: tool() || undefined,
    group: group() || undefined,
  })
  const ranked = useRanked(props.list, query)
  const names = () => props.tools.map((t) => t.tool).sort()
  const picked = createMemo(() => props.tools.find((t) => t.tool === tool()))
  const top = () => ranked.calls()[0]
  const pickSort = (s: SortKey) => {
    setSort(s)
    setOpen(null)
  }
  const pickTool = (t: string) => {
    setTool(t)
    setGroup("")
    setOpen(null)
  }
  const pickGroup = (g: string) => {
    setGroup(g)
    setOpen(null)
  }
  return (
    <div class="tc-stack">
      <div class="tc-bar-row">
        <button type="button" class="tc-link" onClick={props.onBack}>
          ← Breakdown
        </button>
        <Show when={callsHead(ranked.total(), ranked.error())}>
          {(head) => <span class="tu-dim">{head()}</span>}
        </Show>
      </div>
      <Seg label="Rank by" items={SORTS} value={sort()} onPick={pickSort} />
      <div class="tc-filters">
        <select aria-label="Tool" value={tool()} onChange={(e) => pickTool(e.currentTarget.value)}>
          <option value="">All tools</option>
          <For each={names()}>{(t) => <option value={t}>{t}</option>}</For>
        </select>
        <Show when={(picked()?.groupTotal ?? 0) > 1}>
          <select
            aria-label="Group"
            value={group()}
            onChange={(e) => pickGroup(e.currentTarget.value)}
          >
            <option value="">All groups</option>
            <For each={(picked()?.groups ?? []).slice(0, 60)}>
              {(g) => <option value={g.group}>{g.group}</option>}
            </For>
          </select>
        </Show>
      </div>
      <Show when={tool() !== "subagent" && !tool()}>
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
                  <Name mono text={firstLine(c.label) || c.tool} />
                  <b class="tc-v">{v().text}</b>
                  <Show when={sort() !== "newest" && top()}>
                    <Bar
                      part={v().n}
                      whole={valueFor(top() as Call, sort()).n}
                      warn={sort() === "slowest" && c.status === "timeout"}
                      wall={isSub(c)}
                    />
                  </Show>
                  <span class="tu-dim tc-call-meta">
                    <span class="tc-tag">{tool() ? c.group : `${c.tool} · ${c.group}`}</span>
                    {fmtDayTime(c.at)} · {c.agent} <Flag call={c} />
                  </span>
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
          <p class="tu-dim">
            Couldn't load calls: {message()}{" "}
            <button type="button" class="tu-retry" onClick={ranked.retry}>
              Retry
            </button>
          </p>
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
