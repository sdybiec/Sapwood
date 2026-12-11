# 0010 · A resource's modified state

Date: 2026-12-10 · Status: accepted

## Context

The specification says a resource "tracks `isModified`". Until now Sapwood reported the state after a load or save but never changed it. Java EMF's behavior is recorded in `resources/modified-state` and `emfjson/modified-state`.

## Decision

- **`resource.isModified`** is a property that can be read and assigned. Every assignment notifies with `SET` and feature ID 3, as a touch when the value stays the same.
- **`resource.isTrackingModification`** switches tracking, off by default. It notifies with feature ID 5 in the same way.
- **Tracking is an adapter**, as in Java EMF. While tracking is on, the resource puts one adapter of its own on every object it holds; the adapter is visible in the object's `eAdapters()`. It joins when the object joins the resource or tracking is switched on, and leaves when the object leaves or tracking is switched off.
  - Any notification the object delivers that is not a touch sets `isModified` to true, transient features included. The resource notifies each time, as a touch once it is already modified.
  - The order of the object's notification and the resource's follows the order of the object's adapters.
  - An object whose delivery is switched off does not mark the resource.
  - A reference from another resource to an object does not mark the object's resource.
- **Roots**: adding or removing a root of a tracking resource marks it modified before the `ADD` or `REMOVE` notification, and after the loaded state when it is the first root. A root that moves between two tracking resources marks the new one first, then the old one.
- **Loading and saving** end by assigning false. With tracking on, a load marks the resource modified for each root it adds and then sets it back.

## Consequences

- An application that lists an object's adapters sees the tracking adapter while tracking is on.
- `save` writes whether or not the resource is modified.
- Recorded in `resources/tracking-resolve`: resolving a proxy does not mark a tracking resource, since `RESOLVE` is a touch, and neither does setting or clearing an object's ID. A containment proxy carries the tracking adapter of its holder's resource and loses it when resolved; the target keeps the adapter of the resource it is directly in, so a later change to it marks that resource only.
- Batch changes to roots are built (`resources/contents-batch`, `resources/contents-batch-moves`): `addAll`, `set`, `removeAll`, `move` and `clear` on a resource's contents behave like a unique list. A tracking resource is marked once for each root that joins or leaves, before anything else is reported; `move` does not mark it. Roots that a batch add takes from one other resource leave it with a single `REMOVE_MANY`, as for an object's list (ADR 0003); that resource's modified state is reported at once, ahead of the merged removal.
