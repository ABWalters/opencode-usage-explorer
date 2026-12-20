import { page, section, row, frame } from "@abwalters/storyboard/solid";
import { View } from "./view";
import "@ue/gui/styles/tokens.css";
import "@ue/gui/styles/base.css";
import "./ideas.css";

const view={size:[760,"auto"] as [number,"auto"],theme:"light" as const};
export default page("Usage Tool Calls Ideas/Open · Reading tool calls",
  section("Tool contributions and call details",{id:"matrix",...view},row(
    frame(()=><View/>,{id:"shares",title:"TC · Estimated tool results"}),
    frame(()=><View metric="calls" agents scope="read"/>,
      {id:"dispatches",title:"SA · Child calls and recorded usage"}),
  )),
  section("Grouped calls · Inspect a command",{id:"grouped",...view},
    frame(()=><View metric="time" scope="bash" shell/>,{id:"shell",title:"GC · Inside pnpm test"})),
  section("Ranked calls · Find a failure",{id:"ranked",...view},
    frame(()=><View tab="Ranked calls" metric="time" failed/>,
      {id:"failures",title:"RC · Failed calls by run time"})),
);
