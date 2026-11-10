import { shellGroup } from "./shell-group.ts"

const FILE_TOOLS = new Set(["read", "edit", "write", "patch"])
const SHELL_TOOLS = new Set(["shell", "bash"])

/** `.ts` for a path; `(no ext)` for `Makefile` or a directory. */
export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? ""
  const dot = name.lastIndexOf(".")
  return dot > 0 && dot < name.length - 1 ? name.slice(dot).toLowerCase() : "(no ext)"
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname || "(url)"
  } catch {
    return "(url)"
  }
}

/**
 * The group a call belongs to inside its tool: a shell binary, a file extension, a web host, a
 * subagent type or a skill. Tools with nothing to split on (grep, glob, search…) are their own
 * single group.
 */
export function groupOf(tool: string, label: string, sub?: string): string {
  if (SHELL_TOOLS.has(tool)) return shellGroup(label)
  if (FILE_TOOLS.has(tool)) return label ? extensionOf(label) : tool
  if (tool === "webfetch") return label ? hostOf(label) : tool
  if (tool === "subagent") return sub || "(unknown)"
  if (tool === "skill") return label || tool
  return tool
}
