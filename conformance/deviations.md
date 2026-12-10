# Deviations from Java EMF

Accepted, deliberate differences between Sapwood for TypeScript and the Java EMF oracle. Each entry has a matching record in `deviations.json`, which states the expected Sapwood result for the affected steps so the scenario stays green.

## D1 · Containment cycles are rejected

- **Scenario**: `containment/cycle-rejected`, steps 5 and 7, and the final state.
- **Java EMF**: adding an object to a containment feature of one of its own descendants succeeds and creates a cycle, as does adding an object to its own containment list. Recorded on Java EMF 2.44.0.
- **Sapwood**: the operation throws `IllegalArgument` and changes nothing, as the specification's containment rule 3 requires.
- **Reason**: a cycle makes the containment tree unbounded, so `eAllContents`, serialization, deletion and resource membership never terminate or are undefined. Rejecting it early costs one walk up the container chain.
- **Status**: proposed. Pending confirmation that the specification should keep rule 3 rather than follow Java EMF.
