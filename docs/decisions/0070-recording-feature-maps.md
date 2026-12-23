# 0070. Recording changes to feature maps

Date: 2026-12-23 · Status: accepted

## Context

A change to a feature that belongs to a feature map notifies twice: on the feature and on the map. `ChangeRecorder` recorded both, so applying the description made each change twice, and undoing any of them failed with "the feature is unique and already has the value". Nothing covered it: the feature map scenarios had no recorder.

The scenarios `change/apply-feature-maps`, `change/apply-feature-map-opposites`, `change/apply-feature-map-moves`, `change/apply-mixed-content`, `edit/feature-map-commands`, `edit/feature-map-library-commands` and `edit/feature-map-moves` record what Java EMF does.

## Decision

- **Recording**: only the map's change is recorded, as in Java EMF. A member is known by `EClass.eGroupOf`; the text features of mixed content belong to no class and are left out too. Objects that join or leave are still followed through the members.
- **Comparing**: entries with the same feature and value count as equal, since a value that leaves a map and comes back has a new entry.
- **Applying**: the map is made to hold the recorded entries in order, moving and adding from the front and then removing what is left over at the end, as recorded. The edits are worked out from the map as it is, because a change to an opposite may already have moved an entry.
- **Moves between entries**: Java EMF's undo loses values that moved between members or maps. Sapwood puts them back (deviation D10).
- **Writing**: emfjson has no form for a feature map, so `saveChangeDescription` refuses a change that puts entries into one.

The conformance harness wrote the entries in a list change as unnamed objects; it now writes them as any other entry.

## Consequences

- Undo and redo work for feature maps and mixed content, through recorders, transactions and commands.
- A `ChangeDescription` no longer names a map's members. Code that looked for one there finds the map instead, with `EClass.eGroupOf`.
