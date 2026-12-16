const SETUP = /^\s*(?:cd|pushd|export|set|source|\.)\s[^&;\n]*?(?:&&|;)\s*/

/** A command's first line without its leading `cd dir &&` or `export X=1;` set-up, for a row. */
export function rowLabel(label: string): string {
  let line = label.split("\n")[0] ?? ""
  for (let i = 0; i < 4 && SETUP.test(line); i++) {
    line = line.replace(SETUP, "")
  }
  return line.trim() || (label.split("\n")[0] ?? "")
}

const LABEL_MAX = 300

/** Cuts a label to `max` characters, with an ellipsis when something was left off. */
export function clipLabel(text: string, max = LABEL_MAX): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}
