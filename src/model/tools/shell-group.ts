import { GROUP } from "./types.ts"

/**
 * Which group a shell command belongs to: its first real binary, plus the subcommand for the tools
 * where that is what tells calls apart. Never the arguments. Looks at the first line only.
 */

const SUBCOMMAND = new Set(["git", "pnpm", "npm", "gh", "docker", "cargo", "uv", "bun", "mise"])
/** Flags that take a separate value, so the value is not mistaken for the subcommand. */
const FLAG_VALUE = new Set(["-C", "-c", "-R", "-H", "-F", "--git-dir", "--work-tree", "--repo"])
const FLAG_VALUE_MORE = new Set([
  "--dir",
  "--filter",
  "--host",
  "--manifest-path",
  "--directory",
  "--cwd",
])
/** Segments that only set the scene (a directory, a variable) before the real command. */
const SETUP = new Set(["cd", "pushd", "popd", "export", "set", "source", ".", "unset", "local"])
/** Banner-like commands that rarely are the point of a `a; b` chain. */
const NOISE = new Set(["echo", "printf", "sleep", "true", "false", ":", "clear"])
const LOOPS = new Set(["for", "while", "until", "if", "case", "select", "function"])
const SHELLS = new Set(["bash", "sh", "zsh"])
const WRAP = new Set([
  "nice",
  "ionice",
  "time",
  "timeout",
  "env",
  "sudo",
  "nohup",
  "command",
  "exec",
])
/** Options of `timeout`, `nice` and `sudo` that take a separate value, so it is not the command. */
const WRAP_VALUE = new Set(["-n", "-u", "-g", "-s", "-k", "--signal", "--kill-after"])
/** Options of `flock` that take a separate value. The lock file is the first word after them. */
const FLOCK_VALUE = new Set(["-w", "--timeout", "-E", "--conflict-exit-code"])
/** Options of `mise run` that take a separate value, so it is not the task name. */
const MISE_RUN_VALUE = new Set(["-C", "--cd", "-E", "--env", "-j", "--jobs", "-P", "--profile"])
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/
const WORD = /^[a-z][a-z0-9-]*$/
/** A task name as `mise run` takes it: `test`, `specs:lint`, `check.fast`. */
const TASK = /^[a-z][a-z0-9:._-]*$/

/** Splits on `&&`, `||` and `;` outside quotes, stopping at the first pipe. */
function segments(line: string): Array<string> {
  const out: Array<string> = []
  let cur = ""
  let quote = ""
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      cur += ch
      if (ch === quote) {
        quote = ""
      } else if (ch === "\\" && quote === '"') {
        cur += line[++i] ?? ""
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
    }
    if (ch === "\\") {
      cur += ch + (line[++i] ?? "")
      continue
    }
    const two = line.slice(i, i + 2)
    if (two === "&&" || two === "||") {
      out.push(cur)
      cur = ""
      i++
    } else if (ch === ";") {
      out.push(cur)
      cur = ""
    } else if (ch === "|") {
      break
    } else {
      cur += ch
    }
  }
  out.push(cur)
  return out.flatMap((s) => (s.trim() ? [s.trim()] : []))
}

const words = (seg: string) => seg.match(/"[^"]*"?|'[^']*'?|\S+/g) ?? []
const unquote = (t: string) => t.replaceAll(/^["']|["']$/g, "")
const base = (t: string) =>
  unquote(t)
    .replace(/[)};]+$/, "")
    .split("/")
    .filter(Boolean)
    .pop() ?? ""

/** `flock [options] lockfile command…`: the lock file is a word of its own, so it is dropped too. */
function flockCommand(tokens: Array<string>): Array<string> {
  let i = 1
  while (i < tokens.length && tokens[i].startsWith("-")) {
    i += FLOCK_VALUE.has(tokens[i]) ? 2 : 1
  }
  return tokens.slice(i + 1)
}

/** The task `mise run` names: the first word after its options, which may take values. */
function miseTask(rest: Array<string>): string {
  let i = 1
  while (i < rest.length && rest[i].startsWith("-")) {
    i += MISE_RUN_VALUE.has(rest[i]) ? 2 : 1
  }
  return unquote(rest[i] ?? "")
}

/** Drops `nice -n 5`, `timeout 30`, `sudo -u x`, `env A=b`, `A=b` … down to the command itself. */
function unwrap(tokens: Array<string>): Array<string> {
  let t: Array<string> = tokens
  for (;;) {
    const head = t[0] ?? ""
    if (ASSIGN.test(head)) {
      t = t.slice(1)
    } else if (head === "flock") {
      t = flockCommand(t)
    } else if (WRAP.has(head)) {
      let i = 1
      while (i < t.length && (t[i].startsWith("-") || ASSIGN.test(t[i]))) {
        i += WRAP_VALUE.has(t[i]) ? 2 : 1
      }
      if (head === "timeout" || head === "nice") {
        if (/^\d/.test(t[i] ?? "")) {
          i++
        }
      }
      t = t.slice(i)
    } else {
      return t
    }
  }
}

const flagValue = (f: string) => FLAG_VALUE.has(f) || FLAG_VALUE_MORE.has(f)

/** The subcommand words after `bin`, skipping global flags such as `git -C dir`. */
function sub(bin: string, rest: Array<string>): Array<string> {
  let i = 0
  while (i < rest.length && (rest[i].startsWith("-") || rest[i][0] === "+")) {
    i += flagValue(rest[i]) ? 2 : 1
  }
  const out: Array<string> = []
  const max = bin === "gh" ? 2 : 1
  while (out.length < max && WORD.test(unquote(rest[i] ?? ""))) {
    out.push(unquote(rest[i++]))
  }
  return out
}

function classify(seg: string): string | null {
  const tokens = unwrap(words(seg.replace(/^[({!\s]+/, "")))
  const first = tokens[0] ?? ""
  if (!first) {
    return null
  }
  if (LOOPS.has(first) || /^(\$\(|`|\[|test$)/.test(first)) {
    return GROUP.script
  }
  const bin = base(first)
  if (!bin) {
    return null
  }
  const rest = tokens.slice(1)
  if (SHELLS.has(bin) || /^python[\d.]*$/.test(bin)) {
    return /^-[a-z]*c$/.test(rest[0] ?? "") ? `${bin} -c` : bin
  }
  if (bin === "mise" && /^(exec|x)$/.test(rest[0] ?? "")) {
    const at = rest.indexOf("--")
    return at >= 0 ? classify(rest.slice(at + 1).join(" ")) : "mise exec"
  }
  if (bin === "mise" && /^(run|r)$/.test(rest[0] ?? "")) {
    // The task names the check: `mise run specs:lint`, not just `mise run`.
    const task = miseTask(rest)
    return TASK.test(task) ? `mise run ${task}` : "mise run"
  }
  return SUBCOMMAND.has(bin) ? [bin, ...sub(bin, rest)].join(" ") : bin
}

const isSetup = (seg: string) => {
  const t = words(seg.replace(/^[({\s]+/, ""))
  const head = t[0]
  return (
    head !== undefined && (t.every((w) => ASSIGN.test(w)) || SETUP.has(head) || NOISE.has(head))
  )
}

/** The first line with a real command in it, else the first line. */
function pick(command: string): Array<string> {
  const lines = command.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"))
  const lineSegs = lines.slice(0, 6).map(segments)
  return lineSegs.find((segs) => segs.some((s) => !isSetup(s))) ?? lineSegs[0] ?? []
}

/** The group of one shell command (`git status`, `pnpm test`, `rg`, `(script)`), at most 40 chars. */
export function shellGroup(command: string): string {
  const segs = pick(command)
  if (segs.some((s) => /(^|[^<])<<-?\s*['"\\]?\w/.test(s))) {
    return GROUP.script
  }
  const real = segs.find((s) => !isSetup(s)) ?? segs[0] ?? ""
  const group = classify(real) ?? GROUP.shell
  return group.length > 40 ? `${group.slice(0, 39)}…` : group
}

/**
 * The first real binary of a shell command (`pnpm`, `git`, `rg`), with no subcommand and no
 * arguments. For reports that name only the program, as `drivers` does.
 */
export function shellBinary(command: string): string {
  const segs = pick(command)
  const real = segs.find((s) => !isSetup(s)) ?? segs[0] ?? ""
  const first = unwrap(words(real.replace(/^[({!\s]+/, "")))[0] ?? ""
  if (!first) {
    return GROUP.shell
  }
  if (LOOPS.has(first) || /^(\$\(|`|\[|test$)/.test(first)) {
    return GROUP.script
  }
  return base(first) || GROUP.shell
}
