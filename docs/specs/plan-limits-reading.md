# Token Usage Plan Limits Reading Specification

## Purpose

How Token usage reads plan limits from each provider's own usage endpoint with the sign-in OpenCode already holds: sources, windows, caching, failures, refresh timing and fallback between machines. What the ring, tooltip and popover show is in `plan-limits.md`.

## Requirements

### Requirement: Claude limit source `usage.limits-source-claude`

The system SHALL read Claude limits from the usage endpoint `https://api.anthropic.com/api/oauth/usage`, sent with the header `anthropic-beta: oauth-2025-04-20`, using only the sign-in the host already holds.

#### Scenario: Claude sign-in method

- **GIVEN** the Claude sign-in is not the subscription OAuth method
- **WHEN** limits are read
- **THEN** the request is not sent and Claude is reported as unsupported

### Requirement: Codex limit source `usage.limits-source-codex`

The system SHALL read Codex limits from `https://chatgpt.com/backend-api/wham/usage`, sent with the header `chatgpt-account-id`, using only the sign-in the host already holds.

#### Scenario: Codex sign-in methods

- **GIVEN** the Codex sign-in is a ChatGPT browser or headless OAuth sign-in
- **WHEN** limits are read
- **THEN** the request is sent with that sign-in's access token

### Requirement: Claude limit windows `usage.limits-windows-claude`

The system SHALL take Claude's 5-hour window from `five_hour` and its weekly window from `seven_day`, leaving out any window that is absent or invalid.

#### Scenario: Missing Claude window

- **GIVEN** the Claude response has no `seven_day` window
- **WHEN** limits are read
- **THEN** only the 5-hour window is shown

### Requirement: Codex limit windows `usage.limits-windows-codex`

The system SHALL take Codex windows by their length (18000 seconds for 5 hours, 604800 for a week) rather than their slot, leaving out any window that is absent or invalid.

#### Scenario: Team plan

- **GIVEN** a Codex plan that has only a weekly window
- **WHEN** limits are read
- **THEN** only the weekly window is shown

### Requirement: Plan limit caching `usage.limits-cache`

The system SHALL cache a successful provider reading for 60 seconds per provider and sign-in.

#### Scenario: Read within the cache time

- **GIVEN** a provider was read successfully 30 seconds ago
- **WHEN** limits are read again
- **THEN** the cached reading is used

### Requirement: Shared plan limit requests `usage.limits-shared-request`

The system SHALL share one request among concurrent reads of the same provider.

#### Scenario: Concurrent reads

- **GIVEN** two reads arrive while a provider's request is in flight
- **WHEN** both are answered
- **THEN** they share one upstream request

### Requirement: Failed readings not cached `usage.limits-failure-uncached`

The system SHALL NOT cache a failed provider reading.

#### Scenario: Failed reading

- **GIVEN** a provider's request failed
- **WHEN** the next read arrives
- **THEN** the provider is read upstream again

### Requirement: Forced plan limit reads `usage.limits-forced-read`

A forced read SHALL bypass the cache and read the provider, unless the last upstream attempt, successful or not, was within 10 seconds, in which case the result of that attempt is answered without contacting the provider.

#### Scenario: Refresh pressed twice quickly

- **GIVEN** the refresh action was pressed 4 seconds ago
- **WHEN** it is pressed again
- **THEN** the previous result is shown without a new upstream request

### Requirement: Plan limit timeout `usage.limits-timeout`

The system SHALL treat a provider request that has not answered within 10 seconds as failed.

#### Scenario: Slow provider

- **GIVEN** a provider does not answer within 10 seconds
- **WHEN** the read completes
- **THEN** that provider shows "Couldn't read limits: the request failed."

### Requirement: Plan limit failure kinds `usage.limits-failure-kinds`

The system SHALL report a provider read failure as one of: unsupported (the sign-in offers no limits), expired (the sign-in has expired), denied (the provider refused with 401 or 403), or failed (any other failure).

#### Scenario: Refused sign-in

- **GIVEN** the provider answers 401
- **WHEN** the popover shows the failure
- **THEN** it reads "<provider> refused the limits request."

### Requirement: Plan limit retry `usage.limits-failure-retry`

The system SHALL offer Retry for a provider failure of kind expired, denied or failed, but not for unsupported.

#### Scenario: Retry after a refused sign-in

- **GIVEN** the provider answers 401
- **WHEN** the popover shows the failure
- **THEN** it offers Retry

### Requirement: Plan limit refresh cadence `usage.limits-cadence`

The system SHALL read limits when the panel opens and when the user refreshes, and on each 60-second tick only when the last attempt, successful or not, is at least 5 minutes old.

#### Scenario: Recent attempt

- **GIVEN** limits were read 2 minutes ago
- **WHEN** a 60-second tick occurs
- **THEN** no provider request is sent

#### Scenario: Stale reading

- **GIVEN** the last attempt was 5 minutes ago
- **WHEN** a 60-second tick occurs
- **THEN** limits are read again

### Requirement: Stale plan limits kept `usage.limits-stale-keep`

When a refresh fails, the system SHALL keep the last good limits on screen and mark them as old on the ring.

#### Scenario: Ring after a failed refresh

- **GIVEN** limits were read 3 minutes ago
- **WHEN** a refresh fails
- **THEN** the ring shows the old numbers greyed out

### Requirement: Stale plan limits message `usage.limits-stale-message`

When a refresh fails, the system SHALL show "Refresh failed · last read <time> ago" in the popover.

#### Scenario: Popover after a failed refresh

- **GIVEN** limits were read 3 minutes ago
- **WHEN** a refresh fails
- **THEN** the popover reads "Refresh failed · last read 3m ago"

### Requirement: Plan limit machine fallback `usage.limits-fallback`

The system SHALL read limits from the local server first, and take a provider that is not signed in or unsupported there from the next compatible server that can read it, skipping servers that reject the request or do not answer within 20 seconds.

#### Scenario: Local sign-in missing

- **GIVEN** Codex is not signed in locally but is signed in on a second machine
- **WHEN** limits are read
- **THEN** Codex is shown from the second machine

### Requirement: No retry on another server `usage.limits-no-retry-elsewhere`

The system SHALL NOT retry a provider's failure on another server.

#### Scenario: Read failure elsewhere

- **GIVEN** the local server reports Claude as failed
- **WHEN** limits are read
- **THEN** no other server is asked for Claude
