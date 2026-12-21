# Share one usage core between standalone entry points

2026-12-21 · spec [docs/specs/standalone.md](../specs/standalone.md)

## Decision

- CLI and standalone dashboard are thin adapters over one `createUsage` and
  database lifecycle.
- That owned lifecycle resolves and opens the database read-only, applies the
  existing counting rules and produces exact grouped totals. Entry points do
  not duplicate queries or independently reinterpret usage.
- The CLI returns a complete grouped report for a validated scope of at most
  30 days. It does not derive report totals from chart-shaped or row-capped
  presentation data.
- The dashboard serves built assets and a bounded allowlisted API on one
  same-origin server bound to `127.0.0.1`. The server validates Host and
  same-origin Origin, enables no CORS, and exposes no arbitrary path, raw DB
  rows, credentials or write operation.
- Optional API-price estimates are disabled by default, scoped exactly like
  recorded usage, and represented separately with coverage or unavailability.

## Why

Two independently implemented database readers would drift in date handling,
counting rules and database lifecycle. A shared core makes the Rune panel,
CLI and dashboard use the same domain behavior while leaving the adapters
small. A local same-origin server avoids the need for a browser bridge or a
cross-origin API.

## Alternatives

- **Duplicate CLI and dashboard queries:** rejected because the same usage
  rules would have multiple implementations and could disagree.
- **Expose the existing RPC over a broad HTTP surface:** rejected because the
  standalone server needs a narrow local contract, not arbitrary RPC,
  filesystem or database access.
- **Bind to all interfaces or add LAN authentication:** out of scope. The
  dashboard is for one local machine only.

## Trade-off

The shared core may require a small refactor to make lifecycle ownership
explicit. The HTTP adapter must maintain careful request bounds and origin
checks; loopback binding alone is not the security boundary.
