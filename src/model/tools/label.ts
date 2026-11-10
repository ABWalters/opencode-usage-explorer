const SETUP = /^\s*(?:cd|pushd|export|set|source|\.)\s[^&;\n]*?(?:&&|;)\s*/

/** A command's first line without its leading `cd dir &&` or `export X=1;` set-up, for a row. */
export function rowLabel(label: string): string {
  let line = label.split("\n")[0] ?? ""
  for (let i = 0; i < 4 && SETUP.test(line); i++) line = line.replace(SETUP, "")
  return line.trim() || (label.split("\n")[0] ?? "")
}
