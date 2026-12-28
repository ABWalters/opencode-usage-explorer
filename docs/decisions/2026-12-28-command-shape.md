# Show the program and subcommand of slow and repeated shell calls

Status: superseded by [2026-12-28-content-on-request](2026-12-28-content-on-request.md). Kept for
the reasons it records.

## Context

`drivers --tool-time` lists the slowest calls and the repeated shell commands. Until now a
repeated command showed only a keyed hash, so an owner could not tell what it was. Command text
can hold paths, URLs, tokens and env values, so it was never printed.

## Decision

A shell call shows its shape: the program, and the subcommand when it is known. For example,
`git push` or `pnpm test`. Nothing after the subcommand is shown.

The shape is strict. It is null, shown as a dash, unless all of these hold:

- The label has no compound or substitution: no `;`, `&`, `|`, backtick, newline, `$(` or `<(`.
- The first word is a plain program name: lowercase letters, digits and dashes, at most 24
  characters, with no run of four or more digits. Dots, slashes, `=` and uppercase all fail.
- The program is not a wrapper (`env`, `sudo`, `bash`, `cd`, `npx` and similar). A wrapper runs
  another command, so its own name is not enough to show.
- The subcommand is shown only when the program is on a fixed list and the word is on that
  program's list of subcommands. Any other word, including a flag, a path or a branch name, is
  not shown; the program alone is.

Grouping of repeated commands is unchanged: a keyed HMAC of the label, so two calls with different
arguments still count as one command only if their labels match. The shape is a display, not a key.

The timeline prints no tool labels, so it needs no change.

## Consequences

- A user can see what a slow or repeated call was, without arguments, paths or values.
- A command with a risky shape shows a dash. This is deliberate. An owner who wants a shape for
  a program not on the list adds it to the list, which is a reviewed change.
- The subcommand list is a maintained list. A new subcommand is hidden until it is added.
- Residual risk: a program name that is itself a plain word (for example a tool named after a
  token) is shown as the program. The masking in the reader and the digit-run rule reduce this,
  but do not remove it.

## Not done

- Showing shapes in the session timeline. It prints no labels today.
