import { shellGroup } from "./shell-group.ts"
import { GROUP, SHELL_TOOLS, SUBAGENT } from "./types.ts"

const FILE_TOOLS = new Set(["read", "edit", "write", "patch"])

/** `.ts` for a path; `(no ext)` for `Makefile` or a directory. */
export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? ""
  const dot = name.lastIndexOf(".")
  return dot > 0 && dot < name.length - 1 ? name.slice(dot).toLowerCase() : GROUP.noExt
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname || GROUP.url
  } catch {
    return GROUP.url
  }
}

/**
 * The group a call belongs to inside its tool: a shell binary, a file extension, a web host, a
 * subagent type or a skill. Tools with nothing to split on (grep, glob, search…) are their own
 * single group.
 */
export function groupOf(tool: string, label: string, sub?: string): string {
  if (SHELL_TOOLS.has(tool)) {
    return shellGroup(label)
  }
  if (FILE_TOOLS.has(tool)) {
    return label ? extensionOf(label) : tool
  }
  if (tool === "webfetch") {
    return label ? hostOf(label) : tool
  }
  if (tool === SUBAGENT) {
    return sub || GROUP.unknown
  }
  if (tool === "skill") {
    return label || tool
  }
  return tool
}
