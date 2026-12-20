import { createSignal, For, Show } from "solid-js";
import { aggregate, calls, fmtValue, metrics, names, rankCalls, tools, WORST } from "./cast";
import type { Metric } from "./cast";
import { Agents, Choice, Frame } from "./common";
import { Matrix } from "./matrix";
import { Grouped } from "./grouped";
import { Ranked } from "./ranked";

const tabs=["Grouped calls","Ranked calls"] as const;
type Tab=typeof tabs[number];
export function View(p:{metric?:Metric;tab?:Tab;scope?:string;shell?:boolean;
  failed?:boolean;agents?:boolean}) {
  const [m,measure]=createSignal<Metric>(p.metric??"tokens");
  const [tab,go]=createSignal<Tab>(p.tab??tabs[0]);
  const [tool,scope]=createSignal(p.scope??"");
  const [group,sub]=createSignal("");
  const [failed,setFailed]=createSignal(!!p.failed);
  const ranked=()=>tab()===tabs[1];
  const rows=()=>rankCalls(ranked()&&failed()?calls.filter(c=>c.status!=="ok"):calls,
    WORST[m()].sort,{tool:tool(),group:ranked()?group():""});
  const amount=()=>fmtValue(aggregate("tools","selection",rows()),m());
  const unit=()=>m()==="tokens"?"est. tokens":m()==="time"?"run time":rows().length===1?"call":"calls";
  const pick=(name:string)=>{scope(name);sub("")};
  const rank=(t:string,g:string)=>{pick(t);sub(g);setFailed(false);go(tabs[1])};
  const reset=()=>{pick("");setFailed(false)};
  function key(e:KeyboardEvent) {
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
    e.preventDefault();
    const next=e.key==="Home"?0:e.key==="End"?1:ranked()?0:1;
    go(tabs[next]);document.getElementById(`drill-${next}`)?.focus();
  }
  return <Frame>
    <div class="tci-measure" data-storyboard-element-id="measure">
      <Choice options={metrics} labels={names} name="Measure" value={m()} pick={measure}/>
      <small>Tokens estimate tool results, not billed model usage.</small>
    </div>
    <Matrix m={m()} tool={tool()} pick={(t,v)=>{pick(t);measure(v)}}/>
    <section class="tci-drill">
      <div class="tci-nav tci-tabs-row">
        <div role="tablist" aria-label="Call detail" class="tci-tabs">
          <For each={tabs}>{(t,i)=><button id={`drill-${i()}`} role="tab" aria-selected={tab()===t}
            aria-controls="call-panel" tabindex={tab()===t?0:-1}
            onKeyDown={key} onClick={()=>go(t)}>{t}</button>}</For>
        </div><strong data-storyboard-element-id="scoped-total">{amount()} {unit()}</strong>
      </div>
      <div id="call-panel" role="tabpanel" aria-labelledby={`drill-${ranked()?1:0}`}>
        <div class="tci-filters">
          <select aria-label="Tool" onChange={e=>pick(e.currentTarget.value)}>
            <option value="" selected={!tool()}>All tools</option>
            <For each={tools}>{t=><option selected={t.tool===tool()}>{t.tool}</option>}</For>
          </select>
          <Show when={ranked()&&tool()}><select aria-label="Group" onChange={e=>sub(e.currentTarget.value)}>
            <option value="" selected={!group()}>All groups</option>
            <For each={tools.find(t=>t.tool===tool())?.groups??[]}>
              {g=><option selected={group()===g.group}>{g.group}</option>}</For>
          </select></Show>
          <Show when={ranked()}><label><input type="checkbox" checked={failed()}
            onChange={e=>setFailed(e.currentTarget.checked)}/>Failed only</label></Show>
        </div>
        <Show when={ranked()} fallback={<Grouped m={m()} tool={tool()}
          initial={p.shell?"bash/pnpm test":""} rank={rank}/>}>
          <Ranked rows={rows()} m={m()} detail={p.failed} clear={reset}/>
        </Show>
      </div>
    </section>
    <Agents open={p.agents}/>
  </Frame>;
}
