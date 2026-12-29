# Turns as a mode of `events`

Status: accepted.

## Context

An owner wants to compare models by the time one user message takes when it changes files, at the
same effort. The event rows gave no duration per request and no effort, and nothing grouped rows by
user message. OpenCode records no link from an assistant reply to its prompt.

## Decision

`events --turns` prints one `turn` row per user message, in place of the event rows. It is a mode of
the existing command, not a new command, because it reads the same trees and takes the same period,
session and no-sync flags. Request rows gain `variant` and their timing (`durationMs`,
`firstTokenMs`, `toolMs`, `modelMs`). A turn runs from its user message to the next user message in
the same session, and its child sessions' work joins the turn that started them. Model time is busy
time that no tool call covers, which is the wall logic the session reports already use.

## Consequences

- The change is additive. The schema version stays 1. The header gains `mode` and new filter keys.
  Parsers that read rows by `type` see a new type only with `--turns`.
- Turn boundaries rest on the order of messages in a session. If OpenCode changed that order, turn
  grouping would change with it. The spec states the rule so a change is visible.
- A request's model time cannot separate thinking from writing, or the network wait from the model's
  own work. The first-token time is shown separately where OpenCode records it.
- `--type request` now reads tool calls and messages, which costs a little more time per run.

## Not done

- A summary table by model. A reader aggregates the turn rows (for example with `jq`), so the CLI
  keeps one shape.
- A store change. The store already holds each request's window and effort, so the new fields come
  from the store or from a live read of messages.
