# 0004 — Resources and asynchronous proxy resolution

Status: accepted for the phase 0 spike (December 2026)

## Context

Java EMF resolves a proxy inside `eGet`, loading the target resource synchronously. A browser cannot block on input and output, so the spec splits resolution into an explicit asynchronous step and a synchronous accessor. The `proxies/*` and `resources/*` scenarios record what Java EMF does, so the two models can be compared step by step.

## Decision

- **A proxy is an ordinary object** of the target class with a proxy URI (`resource#fragment`). It can be read, written and referenced like any other, as in Java EMF.
- **Reads never resolve and never load.** `eGet` returns the proxy.
- **Resolution lives on `ResourceSet`**, because a proxy alone knows neither its resource set nor who refers to it:
  - `resolve(proxy)` loads the target resource and returns the target, or the proxy when it cannot be found. It replaces nothing.
  - `resolveFeature(object, feature)` resolves the proxies one reference holds and replaces them in place. It is the counterpart of Java EMF's resolving `eGet`, and what the scenarios' `resolve` step runs.
  - `resolveAll(scope?)` does the same for a resource, an object's subtree or the whole set.
- **Load first, then replace.** A resolution loads every resource it needs, concurrently, and only then replaces proxies, in one synchronous pass in content order and feature order. No other code runs between replacements, and a reference that changed while resources loaded is read again rather than overwritten.
- **Replacement follows the recorded traces**: one `RESOLVE` notification per replaced slot (old value the proxy, new value the target, `wasSet` false, `isTouch` true), no update of the opposite end, no uniqueness check, and references with `resolveProxies=false` are never resolved, not even by `resolveAll`. A target of the wrong class throws `WrongType`.
- **Unresolvable proxies stay.** The reference keeps the proxy, and a resource that failed to load records why. The holder's resource records nothing: this decision first had it record the URI in `errors`, which Java EMF does not do (ADR 0020).
- **Resources** hold roots in a unique list and notify with Java EMF's feature IDs (`RESOURCE__CONTENTS` 2, `RESOURCE__IS_LOADED` 4). Path fragments follow Java EMF (`/`, `/1`, `//@shelves.0/@books.1`). Metamodel objects are addressed by name instead (`//Shelf/books`, `//Shelf/%source%`), with the escaping recorded in `resources/metamodel-fragments`; only the characters that recording shows escaped are escaped, and a segment is accepted with or without escapes.
- **Cross-resource containment follows Java EMF**: through a `resolveProxies=true` containment an object can be contained and a resource root at once; through a `resolveProxies=false` containment, gaining one place removes it from the other. An earlier draft proposed one location per object (deviation D2); that was dropped in favor of Java EMF's behavior.
- **Containment proxies resolve in place**: the proxy loses its container, and the target gains the holder as container unless it already has one, which it keeps. `resolveAll` resolves an object's cross-references before its containments and then visits what the containments brought in, in a further load-then-replace round.
- **Loading is a hook for now.** `ResourceSet.loader` fills a resource on demand. URI handlers and format readers replace it in phase 1.

## Consequences

- The spec's original `await resolve(proxy)` could not replace "in place" as written. The spec now says: `resolve(proxy)` returns the target; `resolveFeature` and `resolveAll` replace in place.
- URIs are plain strings and proxy URIs must be absolute. The `URI` class arrived in phase 1 (ADR 0009); resources do not use it for their own URI yet.

## ID fragments (added in phase 1)

Recorded in `resources/id-fragments` and `emfjson/id-fragments`; XMI and emfjson resources behave the same.

- An object whose class has an ID attribute that counts as set uses the ID's text as its fragment, unescaped (`a b/c#d`, and the empty string for an empty ID). When the attribute is not set, which includes an `EInt` ID at its default 0, the object uses its path.
- Objects below an object with an ID still use full paths from the root.
- A fragment that starts with `/` is always a path, even when an object has that text as its ID. Any other fragment is an ID: the first match wins, roots first and then depth first; no match is null.
- Paths still reach objects that have IDs.
- emfjson writes the ID attribute like any other and uses the ID as `$ref` (`a.json#two`); on load a `$ref` may name an ID defined later in the document.
- Lookup by ID walks the resource; there is no ID index yet. IDs a resource holds for its objects, including generated ones, are in ADR 0008.
- After a containment proxy resolves to an object that already has a container, a containment list can hold an object whose container is elsewhere, as in Java EMF. Removing an object from any containment list that holds it clears its container, even when the container is another object, which then still lists it. This is Java EMF's behavior, recorded in `proxies/containment-proxy-remove`.
