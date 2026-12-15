# Usage Explorer supports only the latest OpenCode release, and says so when the database does not match

2026-12-16 · spec [docs/specs/data.md](../specs/data.md)

## Decision

- Each plugin release supports the latest OpenCode release at the time it ships. The README names
  that release and its last database migration. Now that is OpenCode 2.4.2 and migration
  `20261209143635_add_env_secret`.
- There is no code for older database layouts, older plugin APIs or OpenCode 1.
- When the database Worker opens the database, it checks the shape once. It checks the tables and
  columns the SQL uses, and it decodes the newest assistant message with the usage schema.
- If the check fails, every data call returns one error, `unsupported-schema`, that names the
  missing item. The GUI shows one message in place of the views. The message names the tested
  OpenCode version, the running version (`ctx.app.version`) and the missing item. Plan limits do not
  read the database, so they keep working.
- A newer migration alone is not a failure. Only a failed check is.
- `info` carries a contract version. A machine with another version shows "Update Usage Explorer on
  this machine" instead of its data.
- The GUI is loaded by the export name `./gui-experimental`, which OpenCode's host loads by that
  name. The name stays fixed. The plugin also depends on experimental host APIs, so a host change
  can break the panel.

## Why

- The plugin reads OpenCode's database and server API directly, with a light cache and no
  compatibility layers.
- OpenCode changes its schema often: 75 migrations so far, and `PRAGMA user_version` stays 0. A
  version or migration allow-list would break on every release, even when nothing the plugin reads
  has changed. A feature check breaks only when something it reads changes.
- A wrong number is worse than no number. Without a check, a renamed JSON field reads as zero usage,
  with no error.
- The check costs a few `PRAGMA` calls and one row read.

## Alternatives

- Pin an exact OpenCode version or migration: fails on every release, including harmless ones.
- Keep fallback queries for older schemas: more SQL to write and test, for users the plugin does not
  target.
- Read usage through OpenCode's HTTP API: it has no time-bucketed usage today.
- No check: silent zeros, or a crash after an OpenCode update.

## Trade-off

- Users on an older OpenCode, or on a newer one that changed what the plugin reads, see a message
  instead of data until they update.
- A change that keeps a field's name but changes its meaning, such as cost in another unit, passes
  the check. Fixture tests and the release check guard against that.
- Until the tests run against a fixture from the latest release, the version named in the README
  is the target, not a tested fact.
