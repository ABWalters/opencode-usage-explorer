# Token Usage Machines Specification

## Purpose

How Token usage chooses which machine's usage to show: the machine selector, offline machines and the timeout on calls to a machine.

## Requirements

### Requirement: Machine selector entries `usage.machine-entries`

The system SHALL offer one entry per database in the machine selector.

#### Scenario: Two servers on one database

- **GIVEN** two machines report the same database
- **WHEN** the selector is shown
- **THEN** that database appears once, under the first online machine

#### Scenario: Machine change

- **GIVEN** a focused model in Totals
- **WHEN** the user picks another machine
- **THEN** the focus is cleared and the data is reloaded for the new machine

### Requirement: Machine selector hidden for one machine `usage.machine-selector-hidden`

While only one machine is listed, the system SHALL NOT show the machine selector.

#### Scenario: Single machine

- **GIVEN** one machine is listed
- **WHEN** the panel is shown
- **THEN** no machine selector is shown

### Requirement: Offline machine `usage.machine-offline`

If a machine does not answer its identity request within 5 seconds, then the system SHALL list it as offline, with the reason.

#### Scenario: Machine does not answer

- **GIVEN** the selected machine does not answer within 5 seconds
- **WHEN** the panel loads
- **THEN** the machine is listed as offline

### Requirement: Offline notice `usage.machine-offline-notice`

While the selected machine is offline, the system SHALL show an offline notice with a Retry action.

#### Scenario: Notice offers Retry

- **GIVEN** the selected machine does not answer within 5 seconds
- **WHEN** the panel loads
- **THEN** the notice offers Retry

### Requirement: Request timeout `usage.request-timeout`

The system SHALL fail any call to a machine that does not answer within 20 seconds with the message "<machine> didn't answer within 20 s" and a Retry or Refresh action.

#### Scenario: Dead connection

- **GIVEN** a machine stops answering
- **WHEN** a call to it has been pending for 20 seconds
- **THEN** the view shows that message with a Retry or Refresh action, and no endless placeholder remains
