import { createSignal, For, Show } from "solid-js";
import { calls, fmtValue, metricValue, rankCalls, tools, WORST } from "../cast";
import type { Metric } from "../cast";
import { CallRow } from "../common";

export function Grouped(p:{m:Metric;tool:string;initial:string;
  rank:(tool:string,group:string)=>void}) {
  const [open,setOpen]=createSignal(p.initial);
  const [more,setMore]=createSignal(false);
  const groups=()=>tools.filter(t=>!p.tool||t.tool===p.tool).flatMap(t=>t.groups)
    .sort((a,b)=>metricValue(b,p.m)-metricValue(a,p.m)||b.n-a.n||a.group.localeCompare(b.group));
  const label={tokens:"Estimated result tokens",time:"Run time",calls:"Calls"};
  return <div>
    <div class="tci-group-line tci-col"><span>Tool / group</span><span>Failures</span>
      <span>{label[p.m]} ↓</span></div>
    <For each={groups().slice(0,more()?Infinity:3)}>{g=>{
      const key=`${g.tool}/${g.group}`;
      const cs=()=>rankCalls(calls,WORST[p.m].sort,{tool:g.tool,group:g.group});
      return <div class="tci-tree">
        <button class="tci-group-line" aria-expanded={open()===key}
          onClick={()=>setOpen(open()===key?"":key)}>
          <span><i>{open()===key?"▾":"▸"}</i> {g.tool}
            {g.group!==g.tool&&<> <small>/</small> {g.group}</>}</span>
          <span>{g.errors?<em>{g.errors} failed</em>:"—"}</span><b>{fmtValue(g,p.m)}</b>
        </button>
        <Show when={open()===key}><div class="tci-sample"><div class="tci-nav">
          <small>{p.m==="tokens"?"Largest":p.m==="time"?"Slowest":"Latest"} {Math.min(g.n,3)}</small>
          <button class="tci-link" onClick={()=>p.rank(g.tool,g.group)}>Rank all {g.n} →</button>
        </div><For each={cs().slice(0,3)}>{c=><CallRow call={c}/>}</For></div></Show>
      </div>;
    }}</For>
    <Show when={groups().length>3}><button class="tci-link"
      onClick={()=>setMore(!more())}>{more()?"Show fewer groups":`Show ${groups().length-3} more groups`}</button></Show>
  </div>;
}
