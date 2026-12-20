import { createSignal, For, Show } from "solid-js";
import type { JSX } from "solid-js";
import type { Call } from "@ue/wire/tools";
import { rowLabel } from "@ue/model/tools/label";
import { usd } from "@ue/model/format";
import { children, compact, fmtMs, timeAt } from "./cast";

export function Frame(p:{children:JSX.Element}) {
  return <main class="tu tci">
    <header class="tci-head"><small>Session <span>/</span> Atlas index rebuild</small>
      <div><h1>Tool calls</h1><span>04 Nov 2026</span></div>
    </header>
    {p.children}
  </main>;
}
export function Choice<T extends string>(p:{options:T[]; labels:Record<T,string>;
  value:T; pick:(v:T)=>void; name:string}) {
  return <div class="tci-choice" aria-label={p.name} role="group">
    <For each={p.options}>{v=><button aria-pressed={p.value===v}
      onClick={()=>p.pick(v)}>{p.labels[v]}</button>}</For>
  </div>;
}
export function CallRow(p:{call:Call; rank?:number; initial?:boolean}) {
  const [open,set] = createSignal(!!p.initial);
  const c = p.call;
  return <div class="tci-call" data-storyboard-element-id={`call-${c.id}`}>
    <button aria-expanded={open()} onClick={()=>set(!open())}>
      <span class="tci-id">{p.rank ? `${p.rank}`.padStart(2,"0") : open()?"▾":"▸"}</span>
      <span><b>{rowLabel(c.label)}</b><small>{c.tool} / {c.group} · {timeAt(c)} · {c.agent}</small></span>
      <span>{c.status!=="ok"&&<em>{c.status==="timeout"?"Timed out":"Exit 2"}</em>}</span>
      <span class="tci-mono">{fmtMs(c.ms)}</span><span class="tci-mono">~{compact(c.tok)}</span>
    </button>
    <Show when={open()}><div class="tci-receipt">
      <small>{c.tool==="bash"?"Full command":"Full input"}</small><code>{c.label}</code>
      <small>{c.status==="ok"?"Completed":c.status==="timeout"?"Timed out":"Exited with status 2"}
        {" · "}{fmtMs(c.ms)} run time · ~{compact(c.tok)} estimated result tokens</small>
    </div></Show>
  </div>;
}
export function Agents(p:{open?:boolean}) {
  const [open,set] = createSignal(!!p.open);
  return <aside class="tci-agents" data-storyboard-element-id="subagents">
    <button aria-expanded={open()} onClick={()=>set(!open())}>
      <span><b>Subagents</b><small>2 explore dispatches</small></span>
      <span class="tci-wall">1m 30s wall time</span><span>{open()?"▾":"▸"}</span>
    </button>
    <p>Child tool calls count above; dispatches do not. Subagents show recorded child model tokens
      and cost, not tool-result estimates. Child wall time can overlap other work.</p>
    <Show when={open()}><div class="tci-agent-grid tci-col">
      <span>Dispatch</span><span>Wall time</span><span>Child tokens</span><span>Cost</span></div>
      <For each={children}>{c=><div class="tci-agent-grid">
        <span><b>{c.label}</b><small>explore · {timeAt(c)}</small></span>
        <span>{fmtMs(c.ms)}</span><span>{c.tok.toLocaleString("en-US")}</span><span>{usd(c.cost)}</span>
      </div>}</For></Show>
  </aside>;
}
