import type { Call, Agg } from "@ue/wire/tools";
import { aggregate, metricValue } from "@ue/model/tools/aggregate";
import { breakdownOf } from "@ue/model/tools/breakdown";
import { rankCalls, WORST } from "@ue/model/tools/rank";
import { fmtValue } from "@ue/gui/copy/tools";
import { fmtMs } from "@ue/model/duration";
import { compact } from "@ue/model/format";
import type { ToolMetric } from "@ue/model/tools/types";

export type Metric = ToolMetric;
export { aggregate, compact, fmtMs, fmtValue, metricValue, rankCalls, WORST };
export const metrics: Metric[] = ["tokens","time","calls"];
export const names = {calls:"Calls",time:"Time",tokens:"Tokens"};
const start = Date.UTC(2026, 10, 4, 10, 12);
const data: Call[] = [];
function call(tool:string, group:string, label:string, ms:number, tok:number,
  status:Call["status"]="ok", cost=0) {
  const id = data.length + 1;
  data.push({id, tool, group, label, ms, tok, status, cost, at:start + id * 33000,
    agent: tool === "grep" || tool === "read" ? "explore" : "build",
    ...(status === "error" ? {exit:2} : {})});
}
call("bash","pnpm test","cd atlas && pnpm test index:rebuild",72000,4600,"timeout");
call("bash","pnpm test","cd atlas && pnpm test index:lookup",12000,2700);
call("bash","pnpm test","cd atlas && pnpm test paths",6000,1700);
for (const term of ["IndexNode","splitPath","PathEntry"])
  call("bash","rg",`rg ${term} lib/`,2000,1000);
for (const [file,tok] of [
  ["lib/index-reader.ts",9200], ["lib/path-table.ts",7800], ["lib/lookup.ts",5600],
  ["lib/encode.ts",3400], ["lib/tree.ts",2000], ["docs/index.md",5500],
  ["docs/paths.md",4000], ["docs/layout.md",2500],
] as const) call("read",file.endsWith(".ts")?".ts":".md",file,250,tok);
for (const term of ["indexRoot","pathRoot","entryId","joinNode","linkPath","rootDir",
  "foldCase","IndexKey","IndexRef","oldIndex"])
  call("grep","grep",`${term} in lib/`,2000,600,term==="oldIndex"?"error":"ok");
call("edit",".ts","lib/index-reader.ts",1000,1000);
call("edit",".ts","lib/lookup.ts",1000,1000);
call("subagent","explore","Trace the index reader",54000,84500,"ok",0.24);
call("subagent","explore","Check path matching",36000,47500,"ok",0.14);
// The two explore sessions make their ordinary reads and searches during these dispatches.
for (const c of data) {
  if(c.tool==="read") c.at=start+210000+3000*(c.id-7);
  if(c.tool==="grep") c.at=start+260000+3000*(c.id-15);
  if(c.tool==="subagent") c.at=start+(c.id===27?207000:257000);
}
export const all = data;
export const calls = all.filter(c=>c.tool!=="subagent");
export const children = all.filter(c=>c.tool==="subagent");
export const breakdown = breakdownOf("atlas-index",all);
export const tools = breakdown.tools.filter(t=>t.tool!=="subagent");
export const total = aggregate("tools","all",calls);
export const share = (a:Agg,m:Metric,base=total) =>
  Math.round(100 * metricValue(a,m) / metricValue(base,m));
export const timeAt = (c:Call) => new Date(c.at).toISOString().slice(11,19);
