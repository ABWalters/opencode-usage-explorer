# Token Usage Tool Call Grouping Specification

## Purpose

How Token usage groups the calls of a session in the Tool calls tab and how it labels them, including the masking of secrets in call labels. The tab itself is in `tool-calls.md`.

## Requirements

### Requirement: Shell group names `usage.calls-group-shell`

The system SHALL name a shell call's group by its first real binary, without its arguments, dropping set-up segments (`cd`, `export`, `set`, `source`, variable assignments, and `echo`, `sleep` and similar banners) and wrappers (`nice`, `ionice`, `time`, `timeout`, `env`, `sudo`, `nohup`, `command`, `exec`).

#### Scenario: Directory change first

- **GIVEN** a command `cd repo && pnpm test`
- **WHEN** it is grouped
- **THEN** its group is `pnpm test`

#### Scenario: Wrapper

- **GIVEN** a command `timeout 30 git status`
- **WHEN** it is grouped
- **THEN** its group is `git status`

### Requirement: Shell subcommand groups `usage.calls-group-subcommand`

The system SHALL include the subcommand word for `git`, `pnpm`, `npm`, `gh`, `docker`, `cargo`, `uv`, `bun` and `mise` in the group name, skipping global flags such as `git -C dir` before it.

#### Scenario: Flag before subcommand

- **GIVEN** a command `git -C dir log`
- **WHEN** it is grouped
- **THEN** its group is `git log`

### Requirement: GitHub CLI subcommand groups `usage.calls-group-gh`

The system SHALL take two subcommand words for `gh` in the group name.

#### Scenario: gh with two words

- **GIVEN** a command `gh pr view 12`
- **WHEN** it is grouped
- **THEN** its group is `gh pr view`

### Requirement: Mise exec grouping `usage.calls-group-mise-exec`

The system SHALL group `mise exec -- <command>` as the command it runs, and `mise exec` without `--` as `mise exec`.

#### Scenario: Wrapped command

- **GIVEN** a command `mise exec -- pnpm build`
- **WHEN** it is grouped
- **THEN** its group is `pnpm build`

### Requirement: Shell interpreter groups `usage.calls-group-interpreter`

The system SHALL group calls to `bash`, `sh`, `zsh` or `python` by the interpreter name, and by the interpreter name followed by `-c` when given an inline script.

#### Scenario: Inline Python

- **GIVEN** a command `python3 -c "print(1)"`
- **WHEN** it is grouped
- **THEN** its group is `python3 -c`

### Requirement: Script groups `usage.calls-group-script`

The system SHALL group a command that is a loop, conditional, `case`, function or heredoc as `(script)`.

#### Scenario: Heredoc

- **GIVEN** a command containing a heredoc
- **WHEN** it is grouped
- **THEN** its group is `(script)`

### Requirement: Group name length `usage.calls-group-length`

The system SHALL cut a shell group name longer than 40 characters to 39 characters followed by an ellipsis.

#### Scenario: Long name

- **GIVEN** a group name of 50 characters
- **WHEN** it is shown
- **THEN** it ends in an ellipsis after 39 characters

### Requirement: Other tool groups `usage.calls-group-other`

The system SHALL group file tools (read, edit, write, patch) by file extension, with `(no ext)` for a path without one; webfetch by host; subagents by agent type; skills by skill name; and every other tool as one group named after the tool.

#### Scenario: Makefile

- **GIVEN** a read of a file named `Makefile`
- **WHEN** it is grouped
- **THEN** its group is `(no ext)`

#### Scenario: Web fetch

- **GIVEN** a web fetch of `https://example.com/docs`
- **WHEN** it is grouped
- **THEN** its group is `example.com`

#### Scenario: Ungrouped tool

- **GIVEN** a grep call
- **WHEN** it is grouped
- **THEN** its group is `grep`

### Requirement: Secret masking `usage.calls-label-masking`

The system SHALL mask secrets in call labels before they leave the host machine: private key blocks, credentials in URLs, `Bearer` and `Basic` tokens, values of variables or flags named like tokens, passwords, secrets or keys, `Authorization` headers, and common key shapes (`sk-`, `pk-`, `rk-`, `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`, `xox` tokens, `AKIA` and `ASIA` keys, and JWTs), replacing each with `***`.

#### Scenario: Token assignment

- **GIVEN** a command `GITHUB_TOKEN=abc123 gh api /user`
- **WHEN** its label is shown
- **THEN** the value reads `***`

#### Scenario: Credentials in URL

- **GIVEN** a command with `https://user:pass@example.com`
- **WHEN** its label is shown
- **THEN** the password reads `***`

#### Scenario: Masking is not a guarantee

- **GIVEN** a secret in a shape outside the listed patterns
- **WHEN** its label is shown
- **THEN** it is not masked

### Requirement: Label length `usage.calls-label-length`

The system SHALL cut a call label longer than 300 characters to 300 characters followed by an ellipsis.

#### Scenario: Long command

- **GIVEN** a command of 400 characters
- **WHEN** its label is sent
- **THEN** it is 300 characters followed by an ellipsis
