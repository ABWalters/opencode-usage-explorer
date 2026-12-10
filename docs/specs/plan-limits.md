# Token Usage Plan Limits Specification

## Purpose

The plan limits ring in the Token usage header, which shows how much of the user's Claude and Codex subscription limits is left. Its tooltip and popover show the windows behind the ring. How limits are read from each provider is in `plan-limits-reading.md`.

## Requirements

### Requirement: Plan limit ring position `usage.limits-ring-position`

The system SHALL show a plan limits ring at the right edge of the Token usage header, in the same column as the content.

#### Scenario: Ring beside the content edge

- **GIVEN** the panel is shown at any width
- **WHEN** the header is drawn
- **THEN** the ring's right edge lines up with the right edge of the content below

### Requirement: Plan limit ring value `usage.limits-ring-value`

The system SHALL show the tightest window across all accounts in the ring's arc and percentage.

#### Scenario: Tightest window across accounts

- **GIVEN** Claude's weekly window is 41% used and Codex's 5-hour window is 18% used
- **WHEN** the ring is shown
- **THEN** the ring shows 41%

### Requirement: Plan limit ring tones `usage.limits-ring-tones`

The system SHALL show the ring neutral below 80% used, amber from 80% used, and red with a "!" at 100% used or more.

#### Scenario: Near the limit

- **GIVEN** the tightest window is at 85% used
- **WHEN** the ring is shown
- **THEN** the ring is amber and reads 85%

#### Scenario: At the limit

- **GIVEN** the tightest window is at 100% used
- **WHEN** the ring is shown
- **THEN** the ring is red and shows a "!"

### Requirement: Plan limit ring greyed out `usage.limits-ring-greyed`

When the last refresh failed or limits are unreadable, the system SHALL grey out the ring with a marker.

#### Scenario: Refresh failed

- **GIVEN** limits were read 3 minutes ago and the last refresh failed
- **WHEN** the ring is shown
- **THEN** the ring shows the last good percentage greyed out with a marker

#### Scenario: Nothing readable

- **GIVEN** no account has readable limits
- **WHEN** the ring is shown
- **THEN** the ring is greyed out with a marker and no percentage

### Requirement: Plan limit ring loading `usage.limits-ring-loading`

While limits load, the system SHALL show a dashed ring with a placeholder.

#### Scenario: Loading

- **GIVEN** limits have not been read yet
- **WHEN** the ring is shown
- **THEN** it is a dashed ring with a placeholder in place of the percentage

### Requirement: Plan limit tooltip `usage.limits-tooltip`

The system SHALL show a tooltip when the ring is hovered or focused, listing each account's tightest window and when it resets.

#### Scenario: Hover shows the tooltip

- **GIVEN** Claude's weekly window is 41% used and resets in 3 days
- **WHEN** the user hovers the ring
- **THEN** the tooltip lists Claude's tightest window at 41% with its reset time

#### Scenario: Keyboard focus

- **GIVEN** the ring has keyboard focus
- **WHEN** the focus lands on it
- **THEN** the same tooltip is shown

#### Scenario: Stale tooltip

- **GIVEN** the last refresh failed and limits were last updated at 14:05
- **WHEN** the user hovers the ring
- **THEN** the tooltip reads "Couldn't refresh · last updated 14:05"

### Requirement: Plan limit popover `usage.limits-popover`

The system SHALL open a popover when the ring is clicked, listing every window per account, each provider's problems, and a refresh action.

#### Scenario: Every window shown

- **GIVEN** Claude has a 5-hour and a weekly window and Codex has a weekly window
- **WHEN** the popover is open
- **THEN** it lists all three windows under their accounts with their percentages and reset times

#### Scenario: Bars use the ring tones

- **GIVEN** a listed window is at 85% used and another at 40%
- **WHEN** the popover is open
- **THEN** the first bar is amber and the second is neutral

#### Scenario: Problem shown

- **GIVEN** Codex's last refresh failed
- **WHEN** the popover is open
- **THEN** the problem is listed under Codex with "Refresh failed · last read <time> ago"

#### Scenario: Refresh from the popover

- **GIVEN** the popover is open
- **WHEN** the user presses the refresh action
- **THEN** limits are read again, subject to the forced-read rules

### Requirement: Plan limit popover dismissal `usage.limits-popover-close`

The system SHALL close the popover on Escape or on a click outside it.

#### Scenario: Escape closes the popover

- **GIVEN** the popover is open with focus inside it
- **WHEN** the user presses Escape
- **THEN** the popover closes

#### Scenario: Click outside closes the popover

- **GIVEN** the popover is open
- **WHEN** the user clicks outside it
- **THEN** the popover closes

### Requirement: Plan limit popover focus `usage.limits-popover-focus`

When the popover closes by Escape, the system SHALL return focus to the ring.

#### Scenario: Escape returns focus

- **GIVEN** the popover is open with focus inside it
- **WHEN** the user presses Escape
- **THEN** focus moves to the ring

### Requirement: Plan limit popover state not kept `usage.limits-popover-reset`

The system SHALL close the popover each time the panel is reopened.

#### Scenario: Reopen the panel

- **GIVEN** the user left the popover open and the panel was hidden
- **WHEN** the panel is shown again
- **THEN** the popover is closed

### Requirement: Plan limit sign-in states `usage.limits-signin-states`

The system SHALL show a provider with no sign-in, or with a sign-in that offers no limits, as not available in the tooltip and popover, and leave it out of the ring.

#### Scenario: Not signed in

- **GIVEN** Codex has no sign-in on any server
- **WHEN** the popover is open
- **THEN** Codex reads "not signed in"

#### Scenario: Sign-in without limits

- **GIVEN** the Claude sign-in is not the subscription method
- **WHEN** the popover is open
- **THEN** Claude is shown as not available with the reason that its sign-in method does not offer limits

### Requirement: Plan limits are per account `usage.limits-per-account`

The system SHALL show the same plan limits whichever machine is selected in the machine selector.

#### Scenario: Machine selected

- **GIVEN** the user selects a different machine
- **WHEN** plan limits are shown
- **THEN** they are unchanged

### Requirement: Plan limits scope `usage.limits-scope`

The system SHALL NOT show usage history, pace, per-model limits, credits or extra usage in the plan limits.

#### Scenario: Popover contents

- **GIVEN** the popover is open
- **WHEN** the windows are listed
- **THEN** each provider shows only its 5-hour and weekly windows
