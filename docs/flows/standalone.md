# Persona flow: report or inspect local usage outside Desktop

## Persona

A developer wants to understand usage from one local OpenCode database without
opening OpenCode Desktop. They may need a repeatable grouped report or a local
dashboard for exploring a recent period.

## Flow: produce a report

Goal: Produce a complete grouped report from one local OpenCode database.

### Main success scenario

1. The developer runs `usage-explorer usage --by model` or selects `agent` to
   group the report by agent. [usage.cli-command]
2. They accept the default rolling seven days or choose `--this-week` or an
   inclusive local date range; they can select an IANA zone or database.
   [usage.cli-period]
3. The command resolves and displays the actual date scope and zone, then
   reports exact whole-scope recorded token and USD totals with all grouped
   rows. The developer may choose a versioned JSON report for another tool.
   [usage.cli-report-json] [usage.cli-report-text]
4. If they explicitly enable API pricing, they read its estimate and coverage
   separately from recorded USD; JSON output keeps it in its own object.
   [usage.standalone-api-estimate] [usage.cli-pricing-json]

### Extensions

2a. If the selected period exceeds 30 days, the command rejects it instead of
silently shortening the report. [usage.cli-range-limit]
2b. If dates, time zone or period options are invalid, the command reports a
usage error without querying the database. [usage.cli-errors]
3a. If the selected database is missing or unsupported, the command exits with
a diagnostic and no partial report. [usage.cli-errors]

## Flow: explore the dashboard

Goal: Explore recent grouped usage in a local browser.

### Main success scenario

1. The developer runs `usage-explorer serve`, optionally selecting a port or
   database. The command starts a read-only server on `127.0.0.1`; pricing is
   off unless explicitly enabled. [usage.serve-command]
2. They open the local dashboard and inspect the selected scope and grouped
   usage from that one database. [usage.serve-built-assets]
3. The page requests aggregated data through the same-origin bounded API; it
   receives the bounded chart and complete model/agent reports from one shared
   read, not database rows, credentials or a filesystem path.
   [usage.serve-api] [usage.serve-exact-totals]
4. The dashboard and CLI use the shared usage lifecycle and existing counting
   rules, so their exact totals agree with the Rune panel for the same scope.
   [usage.standalone-shared-core]

### Extensions

3a. A request from a mismatched Host or cross-origin Origin is rejected without
returning usage data. [usage.serve-api]
3b. An unknown, unbounded or caller-path-selecting API request is rejected
before querying usage. [usage.serve-api]
4a. If the developer opens the existing Rune panel or preview instead, each
entry point remains available independently. [usage.serve-built-assets]

[usage.cli-command]: ../specs/standalone.md#requirement-cli-usage-command-usagecli-command
[usage.cli-errors]: ../specs/standalone.md#requirement-cli-error-exits-usagecli-errors
[usage.cli-period]: ../specs/standalone.md#requirement-cli-period-selection-usagecli-period
[usage.cli-pricing-json]: ../specs/standalone.md#requirement-cli-json-estimate-usagecli-pricing-json
[usage.cli-range-limit]: ../specs/standalone.md#requirement-cli-range-limit-usagecli-range-limit
[usage.cli-report-json]: ../specs/standalone.md#requirement-stable-json-report-usagecli-report-json
[usage.cli-report-text]: ../specs/standalone.md#requirement-cli-text-report-usagecli-report-text
[usage.serve-api]: ../specs/standalone.md#requirement-same-origin-bounded-local-api-usageserve-api
[usage.serve-built-assets]: ../specs/standalone.md#requirement-built-dashboard-assets-usageserve-built-assets
[usage.serve-command]: ../specs/standalone.md#requirement-standalone-dashboard-command-usageserve-command
[usage.serve-exact-totals]: ../specs/standalone.md#requirement-exact-standalone-totals-usageserve-exact-totals
[usage.standalone-api-estimate]: ../specs/standalone.md#requirement-explicit-separate-api-estimate-usagestandalone-api-estimate
[usage.standalone-shared-core]: ../specs/standalone.md#requirement-shared-usage-lifecycle-usagestandalone-shared-core
