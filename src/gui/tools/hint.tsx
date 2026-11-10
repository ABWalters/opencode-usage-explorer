import { fmtCount } from "../../model/tools/format.ts"
import type { ShellHint } from "../../tool-types.ts"

/** A quiet note: these shell calls were file reads or searches the read, grep and glob tools do. */
export function Hint(props: { hint: ShellHint }) {
  return (
    <p class="tc-hint tu-dim">
      {fmtCount(props.hint.n)} of {fmtCount(props.hint.of)} shell calls were{" "}
      <span class="tc-mono">{props.hint.names.join(", ")}</span>. The read, grep and glob tools do
      that without a shell.
    </p>
  )
}
