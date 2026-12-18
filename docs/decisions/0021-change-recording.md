# 0021 · Change recording: `@emf-sapwood/change`

Date: 2026-12-11 · Status: accepted

## Context

The specification asks for a `ChangeRecorder` that records notifications into a `ChangeDescription` that can be applied and reversed, mapping one-to-one to Java EMF's change model. Java EMF's behavior was recorded first: `conformance/scenarios/change` holds nine scenarios run on `org.eclipse.emf.ecore.change` 2.18.0 through new harness steps (`beginRecording`, `summarize`, `endRecording`, `describeChange`, `applyChange`, `applyAndReverse`).

## Decision

A new package, `@emf-sapwood/change`, depends only on the core. `ChangeDescription`, `FeatureChange`, `ListChange` and `ResourceChange` are plain TypeScript classes with the fields of their Java EMF counterparts. The serialized form is the Sapwood Protocol's change format, a later roadmap row, so the classes are not model objects.

What the recordings show, and Sapwood follows:

- **Order.** Object changes are in the order the objects first changed; feature changes in the order the features first changed.
- **State to go back to.** A feature change holds whether the feature was set and its value. A feature that ends where it started is left out. A many-valued feature that was not set carries no list changes; applying it unsets the feature.
- **List changes** lead from the list as it is to the list as it was: removals front to back, then moves of the elements outside the longest run already in order, then additions front to back, one value each.
- **Reversing** reads the current state before applying. The reverse of list changes is their inverses in reverse order; the reverse of an unset list is one `ADD` of all its values.
- **Applying** goes through the object changes in order.
  - A list of attributes or of plain references has its list changes made one by one.
  - A containment list, a list with an opposite and a resource's contents are made equal to the earlier value with moves, additions and removals, because earlier changes may already have moved objects through an opposite.
  - A container reference is skipped: the containing list puts it back.
  - A single-valued feature is set even when it already holds the value, which notifies a touch.
- **Objects that join and leave.** An object without a container that joins the model is listed in `objectsToDetach`, also when it joins a subtree that is itself new; what is already inside a joining subtree is not listed. An object from the start that ends without container or resource is listed in `objectsToAttach`. An object that joins and leaves again leaves no trace. The recorder keeps following an object that left.
- **`apply`** leaves the description empty; **`applyAndReverse`** turns it into its reverse.

## Fitted rules

Two rules are fitted to recordings, not documented anywhere I may read:

- Which elements move, and where to, in list changes (`list-changes`, `list-changes-references`, `list-changes-duplicates`: 129 pairs of lists).
- The moves that make a containment or opposite list equal to its earlier value (`list-changes-containment`, `list-changes-opposites`: 124 applications).

## Where Sapwood differs

- **Several moves among repeated values.** For two pairs of lists (`cbacba` to `abcabc`, `abcabc` to `aabbcc`) Java EMF orders the moves differently from the fitted rule. Sapwood's list changes still lead to the same list. The pairs are left out of the scenario and covered by a unit test.
- **Objects to attach have no container.** In Java EMF the description contains them; the `container` checks on such objects are left out of the scenarios.

## Not recorded

- Feature maps, proxies and unsettable many-valued features in a recording.
- A single-valued reference with an opposite that already holds the value when applied.
- Resources created or removed in a resource set while recording; Sapwood follows the resources present at the start.

## Consequences

- The conformance runner gives add-on steps the named objects, the value encoding and a per-run store.
- The root build script builds the core before the other packages.
