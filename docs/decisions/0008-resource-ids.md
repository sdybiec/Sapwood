# 0008 · Resource IDs and generated IDs

Date: 2026-12-10 · Status: accepted

## Context

The specification says an object's fragment is its ID when it has one (`xmi:id`, or an `iD` attribute), and that objects in synchronized resources carry IDs, UUIDs by default. ADR 0004 covers the `iD` attribute. This one covers IDs a resource holds for its objects, whatever their class: Java EMF's `XMLResource.getID` and `setID`, its `useUUIDs` mode, and how emfjson-jackson writes and reads them.

Recorded in `resources/explicit-ids`, `resources/generated-ids`, `emfjson/save-resource-ids`, `emfjson/save-generated-ids` and `emfjson/load-ids-option`. The `resources` scenarios use XMI resources, which are Java EMF's own.

## Decision

- **`Resource.getID(object)` and `setID(object, id | null)`** keep two maps, object to ID and ID to object. An ID can be set before the object joins the resource.
- **Fragments**: the resource's ID for the object wins over an ID attribute, which wins over the path. Lookup of a fragment that is not a path tries the resource's IDs first, then ID attributes.
- **Duplicates**: an ID set on a second object is found as that object. Clearing it on the second object removes the lookup entry, so the first object keeps its ID but is no longer found by it. This is what two plain maps do, and it is what Java EMF does.
- **Leaving**: when an object leaves a resource, by any route, the resource forgets its ID and the IDs of what it contains. A plain resource does not give them back when the object returns.
- **`useUUIDs`** is a creation option: `resourceSet.createResource(uri, { useUUIDs: true })`.
  - An object, and everything it contains, gets a generated ID when it joins, unless it already has one in the resource. Before it joins it has none.
  - An ID lost by leaving such a resource is remembered for the object, and it gets the same one back when it joins any resource that generates IDs. Passing through a plain resource in between does not lose it. An ID set by hand is remembered the same way.
  - Clearing an ID with `setID(object, null)` leaves the object without one; nothing is generated in its place.
  - Objects that arrive through a load are left as the document has them, so a document without IDs gives objects without IDs. Objects added after the load get generated IDs.
  - An ID from a plain resource is not carried into a generating one; the object gets a new one.
- **Generated IDs** have Java EMF's form, `_` and 22 base64url characters, built here from 128 random bits (`generateUUID`).
- **Tracking** hooks the two places where an object's container or resource is set. The hook is installed the first time a resource uses IDs, so models without them pay nothing.
- **emfjson** (`useIds`, emfjson-jackson's `OPTION_USE_ID`):
  - On save, every object carries `"@id"` right after `eClass`: the resource's ID, or `null` when it has none. An ID attribute's value is not written as `@id`.
  - References use the ID as `$ref` with or without the option.
  - On load, `"@id"` becomes the object's ID in the resource and references find objects by it. `"@id": null` is skipped. Without the option `@id` is an unknown property.

## Consequences

- **Traces**: a generated ID is random, so both harnesses write `"<id:n>"` for it in `fragment`, `idOf` and `save` results, numbered in order of first appearance in the scenario. `objectAt` takes `{ "idOf": name }` to look an object up by the ID it has at that moment.
- **The property is `@id`**, as emfjson-jackson 2.3.0 writes it. The specification said `_id`; it was corrected to `@id` on 2026-12-10, at the author's decision.
- **Not reproduced**: a plain emfjson-jackson resource starts generating IDs for newly joined objects once any ID has been set in it. Java EMF's XMI resource does not, and Sapwood follows the XMI resource. The emfjson scenarios set IDs after the objects have joined, so the traces do not show it.
- **Not reproduced**: without `OPTION_USE_ID`, emfjson-jackson ignores `@id` silently. Sapwood reports it in `resource.errors` like any unknown property (ADR 0006).
- **Unloading** is recorded in `resources/unload-generated-ids` (ADR 0011).
- **Not recorded**: IDs of objects contained across resources, and `xmi:id` in XMI documents, since the core has no XMI reader.
- A document loaded without IDs into a generating resource stays without them. The synchronization layer needs every object to have one, so it will have to assign them after such a load; that belongs to its phase.
