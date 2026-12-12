# 0022 · Change descriptions as emfjson

Date: 2026-12-11 · Status: accepted

## Context

The specification makes the serialized change description the unit of synchronization: the `change` and `remote` messages carry it "in emfjson", in a form that maps one-to-one to Java EMF's change model so that a Java server applies it with `ChangeDescription.apply()`. ADR 0021 left the description a plain TypeScript object.

## Decision

The serialized form is the document emfjson-jackson writes for a Java EMF `ChangeDescription`. `change/emfjson` records it on Java EMF, with two new harness steps: `saveChange` and `loadChange`.

- `saveChangeDescription(description, uri)` and `loadChangeDescription(document, uri, resourceSet)` go through objects of a dynamic package, `changePackage()`, that holds the serialized part of Java EMF's change metamodel (`http://www.eclipse.org/emf/2003/Change`): the classes, features, order and defaults its registered package reports through the reflective API. The core's emfjson writer and reader do the rest, so references, relative URIs and IDs follow the same rules as any other document.
- **What is written**, as recorded:
  - `objectChanges` as `{ key, value }` entries; each feature change with `featureName`, then `dataValue`, `set` only when false, `referenceValue`, `listChanges`.
  - A list change with `kind` unless it is `ADD`, `dataValues`, `index`, `moveToIndex` unless 0, `referenceValues`.
  - `objectsToAttach` in full, as contained objects. References to them stay inside the document.
  - `resourceChanges` with `resourceURI` and `listChanges`.
  - Not written: `objectsToDetach` and the value of a many-valued feature. A reader works them out from the model.
- **What a reader gets**: the objects to attach are new objects made from the document, so identity is not kept across the wire. The objects to detach are what the changed containment features and resources hold now and will not hold afterwards.
- A description that was read applies and reverses like the one it was written from. Its list values are fixed from the model before the first change is applied.

## Where Sapwood differs

- **References are resolved when the description is read.** Java EMF keeps proxies in a loaded description and sets them into the model when it applies, resolving later. The Java harness resolves them before applying so that the two can be compared.
- **A reference that cannot be found** stays a proxy in the description.

## Not recorded

- A description whose references point at objects outside any resource. Java EMF writes a reference that cannot be read back.
- Resources with IDs were not recorded here; `change/emfjson-ids` records them since (ADR 0023).

## Consequences

- `loadChangeDescription` registers the change package in the resource set's package registry.
- Transactions and the protocol's message envelope are still open.

## Sapwood for Java

The Java side of the format is `dev.sapwood.protocol.ChangeFormat` in the `sapwood-java` module: `write` gives the emfjson document, and `read` gives a description with its references resolved against the resource set, which is the difference described above made into the adapter's job. The harness's `saveChange` and `loadChange` steps call it, and recording through it changed no trace. Its own JUnit tests are not part of CI, which runs no Java.
