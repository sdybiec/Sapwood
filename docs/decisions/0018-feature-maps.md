# 0018 · Feature maps

Date: 2026-12-11 · Status: accepted

## Context

A feature map is a many-valued attribute whose values are entries: a value, and the feature it is a value of. Metamodels made from XML Schemas use them to keep the order of mixed element kinds, and Ecore itself has the data types (`EFeatureMapEntry`). The features that belong to a map are marked by an extended metadata annotation (`group="#name"`), are transient, volatile and derived, and show the map's values, each its own. Without them a document with such a group cannot be read or written, and the phase 2 round trip stops at the first one.

When this was decided the specification did not mention feature maps; it has a section now. What Java EMF does was recorded first: three core scenarios (`featuremaps/group-members`, `group-changes`, `group-edges`) and three XMI ones (`xmi/save-groups`, `load-groups`, `round-trip-groups`), on a new metamodel, `groups.ecore`.

## Decision

- **The map is the storage.** The map attribute's slot holds a `FeatureMap`, an `EList` of `FeatureMapEntry` (`eStructuralFeature`, `value`). A feature that belongs to the map has no storage of its own: its list is a live view of its entries, a single-valued one reads and writes its one entry. `EClass.eGroupOf(feature)` says which map a feature belongs to, from the annotation; `isFeatureMap` says whether a feature is a map. The class cache holds the answer once the package is frozen.
- **Typed access.** `eGet` on the map gives the `FeatureMap`; `map.list(feature)` gives a member's list; `createFeatureMapEntry` and `isFeatureMapEntry` make and test entries. Entries are frozen values.
- **Notifications as recorded.** A change is reported on the member and then on the map, except a move, which the map reports first. Among what the recordings fixed:
  - a member's `ADD` always says `wasSet` true; the map's says whether the map had entries;
  - a value added through a member goes to the map's end; at a position, before the member's value now there; at the member's size, after its last value;
  - a single-valued member is a `SET` on the member and an `ADD`, `SET` or `REMOVE` on the map; setting it to null takes its entry out; unsetting one that has no entry still sends a `SET` from null to null;
  - clearing a member reports the indices removed, on the member and on the map; clearing the map reports each member in the order it first appears, then one `REMOVE_MANY` without indices;
  - a batch added through the map reports one `ADD` or `ADD_MANY` for each member, then one `ADD_MANY` on the map;
  - a move through the map reports the member only when the value's position among the member's values changed;
  - a contained object that moves between members leaves the old one first, and the map then reports the position it worked out before the object left;
  - a resolved proxy is reported on the member and on the map, the map with the position among the member's values.
- **Contents in the map's order.** `eContents` and `eCrossReferences` list what the map holds in the map's order, in the map's place among the features.
- **XMI.** The writer writes each entry as an element named after its feature, in the map's order, where the map feature stands; a reference is always an `href`, also inside the document. The reader needs nothing new: member elements and attributes add to the member, which appends to the map; a repeated single-valued member replaces its entry in place. A `groups.xmi` file and `groups.ecore` written by Java EMF come back byte for byte.
- **Fragments.** `//@contents.1` addresses the object the map's second entry holds, as on Java EMF; an object's own fragment uses its member (`//@parts.0`).

## Where Sapwood differs from Java EMF

- **Deviation D9 (accepted).** On Java EMF, `set` on a member's list returns the replaced feature map entry, which is not an element of that list. Sapwood returns the replaced value.
- **Refused, with unit tests** (`packages/core/test/feature-map.test.ts`):
  - an entry of a feature that does not belong to the map: `IllegalArgument`, where Java EMF throws a `RuntimeException`;
  - replacing an entry through the map by an entry of another feature: `Unsupported`. Java EMF reports a change of the old feature to a value it cannot hold;
  - a batch through the map at a position other than the end, and a batch that would replace a single-valued member's value: `Unsupported`, not recorded.
- **Members with an opposite** (`featuremaps/group-opposites`, `xmi/linked-groups`, metamodel `linked.ecore`): containment members with a container reference, and cross-reference members, single- and many-valued.
  - A change through a member or the map updates the other end before the member and the map report, as for any reference. Removing is the other way round: the member reports, then the other end is updated, then the map reports; for several entries at once, all the members report first.
  - A change from the other end reaches the map as an append: the map reports before the member, and a member's `wasSet` says whether it had values.
  - Such an append to a single-valued member that already has a value adds a second entry instead of replacing the first. The member still reads the first, which keeps its container or opposite, and its notification reports the default as the old value. Sapwood reproduces this, as it does any recorded Java EMF behavior that is not a deviation.
  - Not recorded: a document that saves both ends of such a reference. In the metamodel the scenarios use, the other end is transient, so only the map holds the reference.
- **emfjson has no form for a feature map.** emfjson-jackson fails to save one and reads the map and its members as unknown properties. Sapwood refuses to save a map that has entries (`Unsupported`) and reads the same properties as unknown.

## Not done

- **Wildcards** (`elementWildcard`, `attributeWildcard`): entries of features the class does not declare. With default options Java EMF never fills a wildcard map: elements and attributes the class does not declare are features that are not found, as for any class (`xmi/load-wildcards`). It fills wildcards only in its extended metadata mode, which is left out (ADR 0019). Sapwood keeps such maps empty in the same way; nothing makes the undeclared features that would go in them. Mixed content (text, comments and CDATA between elements) is in ADR 0019.
- **A map that belongs to another map**. `xmi:Extension` is in ADR 0026.
- **`removeAll` through the map with an entry the map does not have**: Java EMF then reports one index too many (`[2, 5, 0]`); the scenario avoids it and Sapwood reports the indices removed.

## Consequences

- `InternalList` is the contract the object model needs of a feature's list; `EListImpl`, the map and its member views implement it.
- Every read of a single-valued feature asks the class whether the feature belongs to a map. For a frozen class that is one map lookup; a class with no feature map answers from a null check.
- The specification has a "Feature maps" section under the core runtime that states these rules.
