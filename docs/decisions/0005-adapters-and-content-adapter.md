# 0005 — Adapters and the content adapter

Status: accepted for phase 1 (December 2026)

## Context

Phase 0 kept an object's adapters in a plain array. Java EMF does more when adapters are added and removed, and the change recorder, the sync client and UI bindings all need a content adapter. The behavior was recorded on Java EMF in `adapters/*` and `contents/*`.

## Decision

- **`eAdapters()` returns an `AdapterList`**, not an array. It offers `add`, `remove`, `includes`, `size`, `toArray` and iteration. A plain array cannot react to removal.
- **Recorded behavior the list reproduces.** The same adapter can be added more than once and is then notified once per entry. Removing an adapter sends it, and only it, a `REMOVING_ADAPTER` notification: no feature, feature ID -1, the adapter as the old value, its index as the position, a touch. Nothing is sent while the notifier's delivery is off.
- **Optional target hooks.** An adapter may implement `setTarget(notifier)` and `unsetTarget(notifier)`, called after it is added or removed. `notifyChanged` stays the only required method.
- **`EContentAdapter`** attaches itself to everything its target contains, follows containment changes and resource contents, and leaves a removed subtree, each object before its contents. It works from the target hooks, so removing it cascades even while delivery is off; an addition made while the container's delivery is off is not followed. Both are as recorded.
- **`eContents` and `eCrossReferences` count only features that are set**, as recorded. Ecore's implied generic types are therefore not in `eContents`. Derived references are in `eCrossReferences`; container references are not. Freezing a package walks every contained object regardless.

## Consequences

- One difference from Java EMF by design: its content adapter resolves the containment proxies it meets when attached. Sapwood never resolves implicitly (spec, Proxies), so a proxy gets the adapter itself and its target takes it over on `RESOLVE`. The scenarios avoid the case where Java EMF would resolve at that moment, so no trace differs.
- A resource set is not a notifier yet, so a content adapter cannot be attached to one.
- Code that pushed onto the array now calls `add`.
