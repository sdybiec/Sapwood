# 0050 · Storage handlers in `@emf-sapwood/storage`

## Context

The specification says version 1 ships `URIHandler`s for `http(s)`, the browser's Origin Private File System and IndexedDB, as well as in-memory (Resources), and puts browser persistence, Bindery's document model and Tessera's partitioning in "the optional storage add-on". The core has had the `URIHandler` interface, the `URIConverter` and `MemoryURIHandler` since phase 1 (ADR 0007). Bindery, the first project to adopt Sapwood, plugs its engines in through the same interface, so the handlers come first in phase 4.

## Decision

- **A new package, `@emf-sapwood/storage`**, holds the three handlers. It depends only on the core and uses only web platform APIs (`fetch`, `indexedDB`, `navigator.storage`), so it has no runtime dependencies of its own. The core keeps the interface and the in-memory handler, and no browser-only code. The user chose this placement in December 2026.
- **`HttpURIHandler`** serves `http` and `https` (or the schemes given): `read` is a `GET` reporting the response's `Content-Type`, `write` a `PUT` with the format's content type, `exists` a `HEAD`, `delete` a `DELETE`. A `404` or `410` means nothing is stored; any other failure rejects with the status. Headers, such as `Authorization`, are given as an object or as a function called for each request. It works wherever `fetch` does.
- **`IndexedDBURIHandler`** serves `idb:` URIs: one record per URI, keyed by the URI's text without its fragment, holding the bytes and the content type. The database (`sapwood`) and object store (`contents`) can be named. It resolves a write only when its transaction completes.
- **`OPFSURIHandler`** serves `opfs:` URIs with an absolute path: `opfs:/projects/a/library.xmi` is a file in nested directories, made on write. Segments are percent-decoded, and empty, `.` and `..` segments are refused. The file system keeps no content type, so `read` reports none and the format is found by the file's extension. A write goes through a writable stream, which replaces the file only when it closes.
- **A URI's fragment is ignored** by all three, as the core's `URIConverter` already trims it.

## Consequences

- An application adds the handlers it needs to `resourceSet.uriConverter.handlers`. Node.js and workers can use `HttpURIHandler`; the other two are for browsers.
- The tests hold all three to one contract (write, read, exists, delete, replacing, copies of bytes, a resource saved and loaded through a resource set), with a small web server for `http`, `fake-indexeddb` for IndexedDB and an in-memory directory for the Origin Private File System. They were also run in headless Chromium 158 in December 2026: each handler saved and loaded a resource, reported its content type as above, and deleted it. That browser run is not in CI.
- File System Access, the local cache of the sync client, Bindery's document model and Tessera's partitioning come later and belong in this package or in `@emf-sapwood/sync`.
