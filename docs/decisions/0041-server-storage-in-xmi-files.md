# 0041. The reference server stores documents as XMI files

## Context

The specification says the reference server's storage "is in memory or plain XMI files by default". Until now it was in memory only: a restart lost every document.

## Decision

- **Opt-in:** `Workspace.setStore(dir)`, or `--store <dir>` on the reference server, keeps every document as a plain XMI file in `dir`. Without it, documents stay in memory, as before.
- **Files:** each document is in `<URI, URL-encoded>.xmi`, written by Java EMF's XMI resource with each object's Sapwood ID as its `xmi:id`, so a client's references by ID still find the same objects after a restart. `index.json` lists each document's URI, file and version.
- **When:** after every applied change, every load (`--document`, `Workspace.load`) and every upgrade. Each file is written to a temporary file beside it and moved into place, so a crash leaves the old file or the new one, never half of one. The document is written first, then the index.
- **A change that cannot be stored is not applied:** the workspace undoes it and the server answers with an `error` saying so.
- **Restart:** `setStore` loads every document the index lists, at its version. The changes that led there are not stored, so a client that opens with an older version gets a snapshot, as when the history no longer reaches back far enough; a change based on an older version is rejected as a conflict.

## Consequences

- Documents, their IDs and their versions survive a restart; their change history does not.
- A reference from one document to another is written as the other document's URI, which the XMI resource does not make relative to the file. Such references are not covered yet; the end-to-end scenarios have none.
- After a change that could not be stored, `@emf-sapwood/sync` reports the `error` to `onError`, but the change it sent never gets an `ack` or `reject`, so its later commands wait behind it until the client opens the resource again. The protocol's reject reasons (conflict, validation, permission) have none for a server that cannot store; adding one is a protocol change, left for when a server needs it.
- If writing the index fails after the document's file was replaced, the file holds the newer version and the index the older one. A restart then serves the newer content under the older version number. The window is small, and it is test infrastructure.
- `WorkspaceStoreTest` covers a restart with IDs and versions, the file's XMI, a client continuing after a restart, a change that cannot be stored, loading, and no store; `UpgradeTest` covers an upgraded document stored at its new version.
