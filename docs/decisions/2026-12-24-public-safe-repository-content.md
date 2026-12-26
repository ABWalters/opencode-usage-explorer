# Treat repository contributions as public-safe

2026-12-24

## Decision

- Apply the public-safe content rules in [AGENTS.md](../../AGENTS.md) to source,
  test fixtures, generated files, and GitHub review material even before release.

## Why

- A clean checkout does not make old commits or hosted review material safe to
  publish. Preventing disclosure at contribution time is easier than removing
  it later.

## Alternatives

- Scrub only at release time. This leaves historical copies and hosted material
  to find and verify, even after the working tree is clean.

## Trade-off

- Use synthetic data for shared evidence. Keep real usage captures and local
  setup details outside the repository and its pull requests.
