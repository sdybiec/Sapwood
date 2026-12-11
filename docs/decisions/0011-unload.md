# 0011 · Unloading a resource

Date: 2026-12-10 · Status: accepted

## Context

A resource could be loaded but not unloaded, so it could not be loaded again. Java EMF's `unload` is recorded in `resources/unload` and `emfjson/unload`.

## Decision

`resource.unload()` does what the recordings show, in this order:

1. Nothing at all when the resource is not loaded.
2. The roots leave. A resource that tracks modification is marked modified once per root. Then one notification: `REMOVE` for one root, `REMOVE_MANY` for several, none when there were no roots.
3. Errors and warnings are cleared, each with a `REMOVE_MANY` notification (feature IDs 6 and 7), also when they were empty.
4. Every object the resource held, in tree order, becomes a proxy for `uri#fragment`, with the fragment it had before the roots left, and loses all its adapters. Each adapter is told with `REMOVING_ADAPTER` and the position it had, unless the object's delivery is off. An object that was already a proxy keeps its URI.
5. The loaded state becomes false (feature ID 4), then the time stamp becomes -1 (feature ID 8), as a touch when it already was.

What stays: the objects keep their values, containers and contents, so the old tree is intact but belongs to no resource. The resource keeps its own adapters, its modified state and its tracking switch. It forgets the IDs it held.

After an unload the resource can be loaded again. References from other resources still point at the old objects; resolving them finds the new objects by the proxy URIs.

Three things came with it:

- **`AdapterList.clear()`**, which unload uses.
- **`resource.warnings`**, beside `errors`. Both are cleared at the start of a load and of a save, as in Java EMF.
- **`resource.timeStamp`**, read-only: 0 until something sets it, -1 after an unload. Nothing else maintains it yet.

## Consequences

- **A Java EMF artifact reproduced**: Java EMF creates the errors and warnings lists when they are first asked for, and a load or save clears, and notifies about, only a list that exists. So a first load sends no such notification, and a load after an unload sends two. Sapwood does the same: reading `resource.errors` or `resource.warnings` counts as asking.
- An application that holds objects across an unload holds proxies afterwards, without the adapters it put on them.
- Clearing errors that are not empty is recorded since `xmi/save-options`: one `REMOVE_MANY` with the old entries, with `wasSet` true.
- Not recorded: objects contained across resources.
- Unloading a resource that generates IDs (`resources/unload-generated-ids`): the proxies carry the generated or explicit ID as their fragment (a generated ID wins over an ID attribute), and the IDs are forgotten for good. An object that returns gets a new generated ID, also where it had an explicit one, unlike an object that was only removed (ADR 0008).
