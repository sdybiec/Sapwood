# 0052. The local cache and the persisted pending queue

Status: accepted (December 2026).

## Context

The specification's Local persistence section asks for two things in the browser: open resources cached in IndexedDB as emfjson with their server version, so a reload reopens them without a network round trip and then asks the server for a `delta`; and the pending change queue persisted too, so offline edits survive a closed tab and replay on reconnect. Offline replay (ADR 0045) already reopens a resource from its last confirmed version and rebases the queue on the server's `delta`, recognizing a change the server took by its transaction ID; but the queue lived in memory.

A pending command is held as the function that builds it (`execute(make)`), because a rebase executes it again on top of other clients' changes. A function does not survive a closed tab.

## Decision

- **A cache interface in the sync add-on.** `SyncClientOptions.cache` takes a `SyncCache` (`get`, `put`, `delete`, `uris`). The package ships `IndexedDBSyncCache` (database `sapwood-sync`, one record per resource, keyed by its URI; a write resolves once IndexedDB commits it) and `MemorySyncCache`, for tests and runtimes without IndexedDB. The sync client runs in the browser (the specification's package table), so the cache lives with it rather than in `@emf-sapwood/storage`, whose handlers store documents, not sync state.
- **What is kept.** For each open resource: the document at the version the server confirmed, as emfjson with IDs; that version, the nsURI and hash it was opened with; each pending command's label, transaction ID, retry count and change, in the Sapwood Protocol's change format from the state before it; and the transaction of the first command if it was sent and not answered. The pending commands are undone to write the confirmed document and redone one by one to write their changes, as the client already does to write the change it sends.
- **When it is written.** After every local command, every message from the server and every restore, once per task: a burst of changes writes once, in order. `SyncClient.flush()` settles when everything so far is written. Nothing is written before an open settles, or while a resource is opened again at an upgraded version.
- **A restored command is its recorded change.** After a reload the command's own code is gone, so a restored pending command applies its recorded change, as the server applies a change, on whatever the model is when it runs: on restore, and again on top of the server's changes in a rebase. It cannot execute once an object it changes is gone (removed by another client, say), and is then dropped with `cannot-execute`, as any command that no longer can. An application that needs its own logic to run again on rebase must make its commands again after a reload.
- **Opening from the cache.** `open` reads the cache first. With a copy, it settles at once with the document and the pending commands, offline too (a `SyncClient` may now be created with a null transport); connected, it then sends `open` with the cached version, and the answer is handled exactly as a reconnect's (ADR 0045): a `delta` is applied with the queue rebased on it, and a command sent before the tab closed is recognized by its transaction ID. Without a copy, `open` asks the server as before. An unreadable copy is reported to `onError` and the resource opened from the server.
- **Closing forgets.** `SyncedResource.close()` stops following the resource and removes its cached copy. A page that is only being closed or reloaded should not call it: its cached copy is what the next session starts from.

## Consequences

- Two end-to-end scenarios reload a client against the Java reference server: `reload-offline` (offline edits survive a reload and are rebased on another client's change) and `reload-unconfirmed` (a change sent before the tab closed is applied once). Every other end-to-end scenario now runs with a cache too, so every message also exercises the writes.
- Writing the cache undoes and redoes the pending commands, so listeners see those notifications, as they already do when a change is sent. With no pending commands it is a plain write of the document.
- A restored command's change names objects by ID; a reference it sets to an object that was removed elsewhere is not checked here, and the server's validation (ADR 0040) rejects it.
- Metamodels are not cached: a page opening from the cache needs the resource's package registered, as for any open.
