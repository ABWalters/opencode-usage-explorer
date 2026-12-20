import { createSignal, For, Show } from "solid-js";
import type { Call } from "@ue/wire/tools";
import { CallRow } from "../common";
import type { Metric } from "../cast";

export function Ranked(p:{rows:Call[];m:Metric;detail?:boolean;clear:()=>void}) {
  const [count,more]=createSignal(3);
  return <div class="tci-ranked">
    <div class="tci-callhead tci-col"><span>#</span><span>
      {p.m==="time"?"Slowest first":p.m==="tokens"?"Largest result first":"Newest first"}
    </span><span>Status</span><span>Time{p.m==="time"?" ↓":""}</span>
      <span>Est. tokens{p.m==="tokens"?" ↓":""}</span></div>
    <For each={p.rows.slice(0,count())}>{(c,i)=><CallRow call={c} rank={i()+1}
      initial={p.detail&&c.id===1}/>}</For>
    <Show when={!p.rows.length}><p class="tci-empty">No calls match these filters.
      {" "}<button class="tci-link" onClick={p.clear}>Clear filters</button></p></Show>
    <Show when={count()<p.rows.length}><button class="tci-link"
      onClick={()=>more(count()+5)}>Show {Math.min(5,p.rows.length-count())} more calls</button></Show>
  </div>;
}
