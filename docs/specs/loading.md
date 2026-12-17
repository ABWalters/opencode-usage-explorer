# Token Usage Loading Specification

## Purpose

How the Token usage panel behaves while data loads, reloads and refreshes, and what it shows when a load fails.

## Requirements

### Requirement: Loading placeholder delay `usage.loading-delay`

The system SHALL show a first-load placeholder only when loading takes longer than 150 milliseconds.

#### Scenario: Fast load

- **GIVEN** a first load that finishes in 100 milliseconds
- **WHEN** it completes
- **THEN** no placeholder is shown

### Requirement: Loading placeholder hold `usage.loading-hold`

The system SHALL keep a shown first-load placeholder for at least 400 milliseconds.

#### Scenario: Shown placeholder

- **GIVEN** a placeholder has been shown for 200 milliseconds
- **WHEN** the load completes
- **THEN** the placeholder stays for another 200 milliseconds

### Requirement: Sessions reload dimming `usage.reload-sessions-dim`

While Sessions content reloads for longer than 150 milliseconds, the system SHALL dim it and keep it visible, without a minimum hold.

#### Scenario: Session switch

- **GIVEN** a session detail is shown
- **WHEN** another session is selected and loads for longer than 150 milliseconds
- **THEN** the previous detail is dimmed until the new one arrives

### Requirement: Totals refresh `usage.reload-totals-steady`

While the same period and group-by reload in the background (a timed refresh), the system SHALL keep the content visible without dimming. A period or unit change is covered by `usage.group-loading`.

#### Scenario: Totals refresh

- **GIVEN** a group-by view is shown
- **WHEN** it refreshes in the background
- **THEN** the previous figures stay at full strength until the new ones arrive

### Requirement: Placeholders `usage.placeholder-totals`

The system SHALL show the first-load placeholder as a scrambling hero and the token-stack animation over an empty axis (see `usage.group-loading`), and stop both animations when reduced motion is preferred.

#### Scenario: Reduced motion

- **GIVEN** the user prefers reduced motion
- **WHEN** a placeholder is shown
- **THEN** it is drawn without animation

### Requirement: Refresh while visible `usage.refresh-visible`

The system SHALL refresh Totals every 60 seconds only while the panel is visible, and make no requests while it is hidden.

#### Scenario: Panel hidden

- **GIVEN** the panel is hidden
- **WHEN** 60 seconds pass
- **THEN** no request is sent

### Requirement: First load failure `usage.failure-first-load`

If the first load fails, then the system SHALL show a status line with a Refresh action.

#### Scenario: First load fails

- **GIVEN** nothing is on screen yet
- **WHEN** the first load fails
- **THEN** a status line with a Refresh action is shown

### Requirement: Refresh failure `usage.failure-refresh`

If a refresh fails over content already on screen, then the system SHALL show "Refresh failed: <reason>" with a Retry action and keep the content.

#### Scenario: Refresh fails

- **GIVEN** Totals is on screen
- **WHEN** a refresh fails
- **THEN** the figures stay and the line "Refresh failed" with Retry appears
