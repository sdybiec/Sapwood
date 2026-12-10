# 0007 · Storage: URI handlers, formats, and `load` and `save`

Date: 2026-12-10 · Status: accepted

## Context

The specification (Resources and resource sets) asks for `Resource.load` and `save` returning promises, a `URIHandler` interface that abstracts storage, and a registry that picks the format for a resource. Until now a resource set had only a `loader` hook, and emfjson was reachable only through `loadEmfJson` and `saveEmfJson` on a document already in memory.

Java EMF's input and output is synchronous, so this layer is Sapwood's own design and has no trace to follow. What a load or save puts in the document and which notifications it sends are recorded (`emfjson/*`, ADR 0006); the plumbing around them is covered by `packages/core/test/storage.test.ts`.

## Decision

- **`URIHandler`**: `canHandle`, `read`, `write`, `exists`, `delete`, all asynchronous, over bytes (`Uint8Array`). Each takes a `URI` without a fragment (a string until 2026-12-10). `read` returns the bytes with the content type (media type) the storage reports, if any; `write` is given one. `MemoryURIHandler` serves one scheme (`mem` by default) from a map. A resource set's `uriConverter.handlers` is the ordered list it tries. A new resource set has no handlers.
- **`ResourceFormat`**: a pair of synchronous functions, `read(resource, bytes)` and `write(resource)`, that do no input or output. A format may name the `contentType` of what it writes. A resource set's `resourceFormats` maps content types and file extensions, or `*`, to formats and falls back to `defaultResourceFormats`, which holds emfjson for `application/json` and `json`.
- **Lookup order**: the content type, when one is known and registered; then the extension of the URI's last path segment; then `*`. Content type parameters and letter case are ignored. An unknown content type, such as `application/octet-stream`, falls through to the extension.
- **`Resource.contentType`** holds what the handler reported on the last load, and the application can set it. `save` uses it to pick the format, so a resource whose URI has no extension can be saved, and passes the format's content type to the handler.
- **`Resource.load()`** reads the bytes, then lets the format fill the resource. It does nothing for a loaded resource. When no handler serves the URI or nothing is stored under it, it rejects and the resource stays unloaded. When the format refuses the document, it rejects and the resource counts as loaded, as recorded for emfjson.
- **`Resource.save()`** lets the format write the bytes, then stores them.
- **Resolution** loads a proxy's resource with `resource.load()` when a handler serves its URI. A resource set's `loader`, when set, still takes its place.
- **emfjson as text** is UTF-8. `parseEmfJson` is a strict JSON parser that returns a `bigint` for an integer a JavaScript number cannot hold exactly, so `ELong` and `EBigInteger` values survive a round trip through storage; `stringifyEmfJson` is its counterpart.

## Consequences

- The specification first named a "resource factory registry keyed by file extension and content type", as in Java EMF. Here one `Resource` class serves every format and the registry holds formats. The specification was reworded to match on 2026-12-10, at the author's decision. That rewording first dropped lookup by content type, for no better reason than that one format needed none. The author restored it the same day: storage often knows the type, and URIs often have no useful extension.
- emfjson is registered under `application/json`, the type HTTP servers send for it. A second JSON format would need a narrower type or its own extension.
- "Content type" here is the media type storage reports. The Cambium section's use of the word, where a root nsURI is a document's content type, is a different thing and plays no part in picking a format.
- `load` and `save` take no options yet. The emfjson options are reachable through `saveEmfJson`.
- Only the in-memory handler exists. The specification's `http(s)`, Origin Private File System and IndexedDB handlers are not in the core's phase 1 scope.
- A missing stored document leaves the resource unloaded. What Java EMF does to a resource whose load fails on input is not recorded.
- `save` always writes, whether or not the resource is modified (ADR 0010 covers the modified state).
