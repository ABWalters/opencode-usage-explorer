import { For } from "solid-js";
import { metrics, names, fmtValue, share, tools, total } from "../cast";
import type { Metric } from "../cast";

export function Matrix(p:{m:Metric;tool:string;pick:(tool:string,m:Metric)=>void}) {
  return <table class="tci-matrix" data-storyboard-element-id="contributions">
    <caption>Tool contributions</caption>
    <thead><tr><th scope="col">Tool</th>
      <For each={metrics}>{m=><th scope="col" classList={{focus:p.m===m}}>
        {m==="tokens"?"Est. result tokens":names[m]}
        <strong>{fmtValue(total,m)}</strong>
      </th>}</For>
    </tr></thead>
    <tbody><For each={[...tools].sort((a,b)=>a.tool.localeCompare(b.tool))}>{t=><tr>
      <th scope="row">{t.tool} {t.errors>0&&<em>{t.errors} failed</em>}</th>
      <For each={metrics}>{m=><td classList={{focus:p.m===m}}>
        <button aria-pressed={p.m===m&&p.tool===t.tool}
          aria-label={`Inspect ${t.tool} by ${names[m]}`} onClick={()=>p.pick(t.tool,m)}>
          <strong>{fmtValue(t,m)}</strong><small>{share(t,m)}%</small>
          <span class="tci-track"><i style={{width:`${share(t,m)}%`}}/></span>
        </button>
      </td>}</For>
    </tr>}</For></tbody>
  </table>;
}
