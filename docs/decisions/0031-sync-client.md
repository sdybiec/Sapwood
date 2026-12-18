# 0031 · The sync client

## Context

The specification's editing sequence (Java reference server, step 1–6) has the client run commands locally, queue their change descriptions, and on `remote` or `reject` undo its pending changes, apply the server's changes and re-execute its pending commands. The reference server (ADR 0030) applies forward change descriptions and rejects a change made against an older version when it touches an object and feature changed since.

## Decision

- **`@emf-sapwood/sync`** holds `SyncClient`, one per connection, and `SyncedResource`, one per open resource. The connection is a small `Transport` interface; `webSocketTransport` adapts the standard `WebSocket`.
- **Commands are given as functions that build them.** Commands in `@emf-sapwood/edit` run once, and rebase needs to run them again, so `execute(make)` calls `make` each time. A command that changes objects it holds (as an `AddCommand` holds the objects to add) adds the same objects again; they keep their IDs.
- **One change in flight.** Each pending command is recorded with a `ChangeRecorder`. The first is sent as a forward description from the server's version; the next goes once the server answers. A command's description is turned forward to be written and back again, with any later pending commands undone around it.
- **Answers from the server:**
  - `ack` with no other change in between: the local model already matches the server.
  - `remote` while nothing is in flight: undo the pending commands (none can be pending without one in flight), apply, done.
  - `remote` while a change is in flight: kept until the answer. On `ack`, the server applied the remote changes and then ours as sent, so the client does the same: undo pending, apply the remote changes, redo the acknowledged change from its own description, re-execute the rest.
  - `reject` with reason `conflict`: undo pending, apply the remote changes, re-execute every pending command and send again. After `maxRetries` (3) the command is dropped.
  - `reject` for another reason: the command is dropped, as the same change would be rejected again.
  - A command that no longer passes `canExecute` on re-execution is dropped. Dropped commands are reported to `onDropped`.
- **IDs.** Resources are created with `useUUIDs`, so objects get IDs on joining and get them back when undo or redo takes them out and back. The change format writes and reads `"@id"` for the objects a change brings in (`saveChangeDescription(…, { ids })`, `loadChangeDescriptionWithIds`), as `ChangeFormat` does in Java.

## Consequences

- Four end-to-end tests run TypeScript clients against the Java reference server over a real WebSocket: opening, changes with new objects, concurrent changes to different features, and a conflict that is rebased; in each, both clients and the server end with the same document. Ten unit tests script the server.
- Running them found a server bug: a standalone server had not registered Java EMF's change metamodel, so it could not read any change. `Workspace` now registers it; the Java tests had hidden it by loading the change model in the same process.
- Containment lists change as a whole (ADR 0021), so two clients adding to the same list at once conflict, and the second is rebased.
- The end-to-end tests need a Java build and are skipped without one. CI builds the server for them and sets `SAPWOOD_REQUIRE_SERVER`, which turns a skip into a failure.
- Not done: the `delta` path when a client reopens with pending commands, a local cache, `upgrade-required`, and joining the editing domain's command stack, whose undo would have to be sent as a change too.
