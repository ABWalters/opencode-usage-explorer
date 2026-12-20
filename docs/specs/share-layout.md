# Usage share and session-map layout specification

## Requirements

### Share strip `usage.share-strip`

The system SHALL represent model, agent and cost-driver shares with a strip
whose segments are separated by a 2 px surface gap. Model and agent segments
and row names SHALL toggle the same cross-filter. Each segment, its row swatch
and its row meter SHALL use the same color. Cost-driver segments SHALL be
read-only and SHALL use cost shares. The cost facts SHALL prominently show the
existing cache hit rate.

#### Scenario: Cross-filter a model or agent

- **GIVEN** Model, agent and share strip data are visible
- **WHEN** a user activates a model or agent segment or row name
- **THEN** the linked table and strip emphasis show the same cross-filter

#### Scenario: Cost driver strip

- **GIVEN** Cost drivers is visible
- **WHEN** cost-driver shares are drawn
- **THEN** segment widths are based on cost, and activating a segment does not
  change selection

### Session map packing `usage.session-map-pack`

The system SHALL rank sessions in the selected date period by the selected
metric, consider at most 20, and pack the ranked prefix. It SHALL remove the
lowest-ranked candidate and repack until each slot is at least 116 by 84 px,
except that a field narrower than 116 px MAY show its first tile at the
available width. The map SHALL not overflow, and it SHALL show the drawn count
against all in-period sessions without a remainder tile.

#### Scenario: Drop a session that cannot fit

- **GIVEN** the ranked candidates include slots smaller than 116 by 84 px
- **WHEN** the map is laid out
- **THEN** the lowest-ranked candidates are discarded until all remaining
  slots fit, and the remaining tiles are repacked

### Session map tile `usage.session-map-tile`

Each tile SHALL show its full session title as a tooltip and accessible name,
the metric value and date, and SHALL clamp the visible title to two 14 px lines
with an ellipsis when required. Detail SHALL use the full title. Inactive,
hovered and selected tile fills SHALL use 13%, 23% and 39% opacity respectively;
text SHALL remain fully opaque. Selection SHALL add a 4 px solid inset lower
edge, distinct from a 2 px dashed blue inset keyboard-focus outline.

#### Scenario: Keyboard focus is not selection

- **GIVEN** focus is moved to a session tile with Tab
- **WHEN** the tile receives keyboard focus
- **THEN** its selected state does not change and the dashed focus outline is
  visible

### Session-map detail return `usage.session-map-return`

Activating a session tile SHALL open its detail and focus the detail heading.
Back or Escape SHALL return focus to the invoking tile without changing
selection. If resize removes that tile, focus SHALL move to the first visible
tile. A late detail response SHALL NOT take focus from the user.

#### Scenario: Return after detail

- **GIVEN** a tile opened detail
- **WHEN** the user returns with Back or Escape
- **THEN** focus returns to that tile without changing its selection
