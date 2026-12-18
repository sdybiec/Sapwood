# 0054. Snapshots on demand

Status: accepted (December 2026).

## Context

The specification's UI framework integration section asks for "an immutable, structurally shared snapshot of a subtree", for frameworks or tools that need one, "derived from the live model, never the other way round". ADR 0053 placed snapshots in `@emf-sapwood/signals`, next to the observer UI frameworks already use. Like the rest of the UI bindings, they are Sapwood's own design, resting on the notification stream that conformance scenarios cover.

## Decision

- **`ModelObserver.snapshot(object)`** returns an `EObjectSnapshot`: the live `object`, its `eClass`, and frozen `values` by feature name for every feature that is not derived. Attributes are as they are, a many-valued one as a frozen array; contained objects are snapshots in turn; other references, the container reference included, are the live objects they point at. Derived features are left out: a class may compute them without notifications, so a snapshot could not tell when they change.
- **Structural sharing.** The first snapshot of an object puts a content adapter on it, which follows its contents as they change. Every real change (not a touch) counts against the changed object and each of its containers. Taking a snapshot again rebuilds only the objects whose count moved, and gives back the earlier snapshot of every part in which nothing changed, so a framework that compares by identity sees exactly what changed. A snapshot is never changed once taken.
- **Objects that come and go.** An object the adapter starts to follow (when it joins the tree, or when a container's snapshot is first taken) counts as changed, since its changes while it was outside were not counted.
- **Never resolving.** Values are read without resolving proxies, as Sapwood reads everywhere, so taking a snapshot loads nothing.
- **Lifetime.** The adapters stay on the trees snapshotted until the observer is disposed.

## Consequences

- Snapshots serve tools that diff, serialize or hand a frozen tree to a renderer; the hooks of `@emf-sapwood/react` follow the live model and do not need them.
- A snapshot is taken on request, not pushed: to be told when a subtree changed, subscribe to the objects with the observer, or take a snapshot again and compare identities.
- The live objects in a snapshot's references can still change; only the contained tree is frozen.
