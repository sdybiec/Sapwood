# Deviations from Java EMF

Accepted, deliberate differences between Sapwood for TypeScript and the Java EMF oracle. Each entry has a matching record in `deviations.json`, which states the expected Sapwood result for the affected steps so the scenario stays green.

## D1 · Containment cycles are rejected

- **Scenario**: `containment/cycle-rejected`, steps 5 and 7, and the final state.
- **Java EMF**: adding an object to a containment feature of one of its own descendants succeeds and creates a cycle, as does adding an object to its own containment list. Recorded on Java EMF 2.44.0.
- **Sapwood**: the operation throws `IllegalArgument` and changes nothing, as the specification's containment rule 3 requires.
- **Reason**: a cycle makes the containment tree unbounded, so `eAllContents`, serialization, deletion and resource membership never terminate or are undefined. Rejecting it early costs one walk up the container chain.
- **Status**: accepted (December 2026). The specification keeps rule 3.

## D2 · No cross-resource containment

- **Scenarios**: `resources/contents` (steps 16 to 24) and `resources/root-into-container` (steps 9 to 20), with their final resource contents.
- **Java EMF**: for a containment reference with `resolveProxies=true`, which is Ecore's default, an object can be a resource root and contained at once. Adding a root to such a containment leaves it in the resource's contents, and adding a contained object to a resource leaves it in its container. For `resolveProxies=false` containments Java EMF removes it from the other place (`resources/root-into-plain-containment`).
- **Sapwood**: every containment behaves as Java EMF's `resolveProxies=false` containments do. An object is a resource root or contained, never both; gaining one place removes it from the other, with a `REMOVE` notification there first. Proxies held in containment references are not resolved.
- **Reason**: the specification's containment rule 1 says adding an object to a containment feature removes it from its previous container or resource contents. One location per object keeps `eResource`, fragments and deletion simple.
- **Cost**: models that Java EMF splits across files by cross-resource containment (containment proxies) cannot be represented as they are. That may matter for Tessera-partitioned models.
- **Status**: proposed. Pending a decision on whether Sapwood needs cross-resource containment.
