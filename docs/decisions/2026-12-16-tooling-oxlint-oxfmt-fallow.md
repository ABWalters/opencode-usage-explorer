# Tooling uses oxlint, oxfmt and fallow; the plugin does not use Effect-TS

2026-12-16

## Decision

- Replace Biome with oxlint for linting and oxfmt for formatting. Pin oxfmt to an exact version,
  because it is pre-1.0.
- Add fallow for dead code, duplicate code, CSS checks, layer boundaries and import cycles. Its
  boundary rules enforce the layers in the README's layout.
- Keep a small ownership check script for two rules that no tool covers. Time constants live only in
  `src/shared/time.ts`. The retry-button class lives only in `src/gui/ui/`.
- Do not adopt Effect-TS, not for the whole plugin and not for one module. Keep zod. Use
  `AbortSignal.timeout` and a small bounded retry for timeouts.

## Why

- Biome gives this repo no Solid rules, so switching loses no checks.
- oxlint and fallow cover the import-cycle, layer and duplicate checks that Biome does not.
- The host already accepts zod through the Standard Schema interface. After the rollup goes, the
  server is a set of plain SQL readers, one Worker client and the plan-limits reader.
- Effect would add a second reactive model beside Solid. It would also bring a second copy of
  Effect next to the host's copy, and their types do not mix.

## Alternatives

- Keep Biome: works, but has no layer rule and no duplicate or dead-code check.
- Add knip, jscpd and dependency-cruiser: three tools where fallow covers all three.
- Adopt Effect for the server: a large API and a second runtime, for little gain once the rollup is
  gone.

## Trade-off

- oxfmt may change its output between versions. Pinning limits this. If it changes often, keep
  oxlint and fallow, and return to Biome for formatting only.
- The CI line limit for `max-lines` is 200, not 150. The 150-line figure is a guide only.
- Complexity checks start as warnings, because many functions are over the limits today.
- Revisit Effect if the plugin API becomes Effect-first, for example if the promise API is
  deprecated.
