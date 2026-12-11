# Deviations from Java EMF

Accepted, deliberate differences between Sapwood for TypeScript and the Java EMF oracle. An entry that affects a scenario has a matching record in `deviations.json`, which states the expected Sapwood result for the affected steps so the scenario stays green. An entry whose cases cannot be recorded on the oracle has no scenario and names the unit tests that cover Sapwood's side.

## D1 · Containment cycles are rejected

- **Scenario**: `containment/cycle-rejected`, steps 5 and 7, and the final state.
- **Java EMF**: adding an object to a containment feature of one of its own descendants succeeds and creates a cycle, as does adding an object to its own containment list. Recorded on Java EMF 2.44.0.
- **Sapwood**: the operation throws `IllegalArgument` and changes nothing, as the specification's containment rule 3 requires.
- **Reason**: a cycle makes the containment tree unbounded, so `eAllContents`, serialization, deletion and resource membership never terminate or are undefined. Rejecting it early costs one walk up the container chain.
- **Status**: accepted (December 2026). The specification keeps rule 3.

## D3 · Malformed emfjson documents are rejected

The number D2 was used for a proposed deviation that was withdrawn (cross-resource containment now follows Java EMF) and is not reused.

- **Scenario**: none. emfjson-jackson 2.3.0 drops data silently for some of these documents and does not terminate for others (`null` in place of a list, or inside one), so they cannot be recorded. Covered by `packages/core/test/emfjson.test.ts`.
- **emfjson-jackson**: a root without `eClass` or with an unknown class, a contained object of an abstract type without `eClass`, and a `$ref` with a resource part and no `eClass` are dropped silently; a document that is a string or number gives an empty resource; one object or `null` where a list is expected, or `null` in a list, sent it into an endless loop. Each observed once while recording.
- **Sapwood**: throws `IllegalArgument` for a missing or unknown `eClass` where one is needed, a document that is not an object or array, and a non-list or `null` where a list is expected. A `$ref` with a resource part and no `eClass` becomes a proxy of the reference's type. A property with no persisted feature is skipped and reported in `resource.errors`.
- **Reason**: silently dropped data is a loss the caller cannot see, and a load that never returns cannot be reproduced at all. Rejecting the document names the problem at the point it occurs.
- **Status**: accepted (December 2026). The full table is in ADR 0006.
