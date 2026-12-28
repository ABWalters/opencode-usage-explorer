# Show message and command content on request, masked

Status: accepted. Supersedes the shape rule in [2026-12-28-command-shape](2026-12-28-command-shape.md)
and the "no content" requirements in `docs/specs/drivers.md` and the session timeline's first
rule. Keeps the public-repository rule in [2026-12-24-public-safe-repository-content](2026-12-24-public-safe-repository-content.md).

## Context

The CLI runs locally, on the user's own chats. The earlier rules kept all message text, tool input,
commands and paths out of every output. That made the reports unable to say what a slow or
repeated call was: a shell call showed only its program and subcommand, and a `drivers
--tool-time` row could not be matched to a command the user recognised. The rule protected
against a leak that the local run does not create.

## Decision

- Content is available on request. It is never a default in a summary report.
- Commands are printed in full, masked by the reader as before: secrets replaced by `***`, the
  label cut at 300 characters, and line breaks shown as `\n`. The program-and-subcommand allowlist
  is removed.
- `events` adds text with `--text` (clipped to 300 characters) and `--full-text` (up to 4000). It
  adds the input of a tool, the path of an edit, the error of a failed call, and the text of user
  messages and final replies. Without the flag, none of these is printed.
- Content is read live from OpenCode's database for each run and masked before it is printed. The
  store never holds content, so the store stays a set of figures that can be rebuilt.
- The plugin and the dashboard are unchanged. This decision only covers the CLI.
- The repository, its fixtures, tests and pull requests still use synthetic data only. The
  public-safe rule is not changed.

## Consequences

- An owner can see what a slow or repeated command was. A shared report that holds such content
  is the owner's choice: nothing prints the content without the flag.
- Masking is the only protection. The patterns in `src/model/tools/redact.ts` cover the shapes
  they name, and a secret outside those shapes is printed as it is. A secret that straddles the
  read cap may show partly. These are residual risks of opt-in text.
- A new kind of secret needs a new pattern in that file, reviewed like any other code.
- The session timeline keeps its no-content behaviour for now; the text lives in `events`.
