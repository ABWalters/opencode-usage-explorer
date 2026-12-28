# Leave temp-directory sessions out of every store report, with one stored flag

Status: accepted.

## Context

`context` and `drivers` left out sessions in system temp directories, but `usage`, `sessions`,
`cache` and `session` counted them. The same week therefore gave different numbers from different
commands. The temp rule was also computed from each session's directory in two places.

## Decision

- Every store report (`usage`, `sessions`, `session`, `cache`, `events`) leaves temp sessions out
  by default, and `--include-temp` counts them. `drivers` and `context` keep their rule and now
  share the same function (`src/model/temp-dirs.ts`).
- The store records each session's `directory` and a `temp` flag at load time. This is store
  layout version 5: the store rebuilds on the next run, as it always does when its layout changes.
- The count of left-out sessions is printed in text and in the JSON `excluded.temporaryDirectory`.
- The flag is opt-in per report. The dashboard and the plugin do not pass it, so their numbers do not
  change.

## Consequences

- A session that moves between directories is not re-flagged until it reloads. Sessions do not
  change directory in OpenCode, so this does not happen in practice.
- The temp roots are `/tmp`, `/var/tmp` and the OS temp folder at load time. A run under a different
  `TMPDIR` needs a rebuild to see a different set; `sync --rebuild` does that.
