# Phase 3 · Editing and the reference server — status

Scope (specification, Roadmap): the editing domain with commands, the command stack and validation; the Java reference server with the Sapwood Protocol's messages and Cambium upgrades; the sync add-on with its pending queue and rebase; end-to-end runs of the conformance suite against the server.

Gate: end-to-end and rebase scenarios pass against the server.

Phase 2 is complete; see [phase-2.md](phase-2.md). This table tracks what phase 3 adds. An item is done when its scenarios are recorded on Java EMF, or run against the reference server, and pass.

| Item | Package | Status | Evidence |
| --- | --- | --- | --- |
| Commands: `SetCommand`, `AddCommand`, `RemoveCommand`, `MoveCommand`, `ReplaceCommand`, `DeleteCommand`, `CompoundCommand`, with undo by recording | `edit` | Done | `edit/set-command`, `edit/list-commands`, `edit/can-execute`, `edit/delete-command`; execute recorded on EMF.Edit 2.25.0, undo and redo on Java EMF's change model (ADR 0029) |
| Command stack: linear undo and redo, save point for `isModified`, listeners; read-only resources | `edit` | Done | `edit/command-stack`, `edit/can-execute`; resources loaded read-only are read-only to the domain (unit tests) |
| Validation: `EValidator` registry, built-in multiplicity, type, containment and unique-ID checks, `Diagnostic` trees | `edit` | Partly | `validation/multiplicity`, `validation/references`, `validation/ids-and-keys`, `validation/order` recorded on Java EMF; constraints in TypeScript per class (unit tests; ADR 0033). Checks Java EMF's API cannot easily break, such as type, are not recorded; the server does not validate changes yet |
| Reference server: a `ResourceSet` per workspace, resource versions, WebSocket transport with HTTP fallback | Java | Partly | `Workspace` and `ReferenceServer` with eight end-to-end tests over a real WebSocket (ADR 0030); no HTTP fallback, storage in memory only |
| Protocol messages: `open`, `snapshot`, `delta`, `change`, `ack`, `reject`, `remote`, `close` | Java, `sync` | Done | Server side with an `error` message (ADR 0030); TypeScript side in `@sapwood/sync` (ADR 0031) |
| Identity: UUIDs on creation in synchronized resources; changes refer to objects by resource URI and ID | `sync` | Done | New objects keep their IDs on every client and the server (`packages/sync/test/server.test.ts`, ADR 0031) |
| Sync client: pending queue, resend, rebase by re-executing commands | `sync` | Done | `SyncClient` with unit tests and four end-to-end tests against the Java server (ADR 0031) |
| Upgrades through Cambium: `upgrade-required`, `upgrade`, `upgraded`; the version handshake on `open` | Java, `sync` | Open | |
| Live oracle: any scenario run against Java EMF through the server on demand | Java | Open | |
| End-to-end runs: interchange and change descriptions across the wire, concurrent scripted clients | conformance | Partly | The gate. Six scenarios in `conformance/end-to-end` (concurrent features, conflict and rebase, adds to one list, a command queued behind a remote change, a dropped command, new objects with IDs) run two clients against the Java server in CI (ADR 0032); upgrades not yet |

Carried over from phase 2:

| Item | Package | Status | Evidence |
| --- | --- | --- | --- |
| Code generator input: `.genmodel` and Cambium's evolution manifest | `codegen` | Open | Waits on agreeing the manifest's format with Cambium |
| Objects brought back by undo or redo get their IDs back | `change`, `sync` | Done | Synchronized resources generate IDs and restore them on return; changes carry `"@id"` (ADR 0031) |

## Order of work

1. Commands and the command stack, because every user edit goes through them and the sync client re-executes them on rebase.
2. The reference server and the protocol messages, first for a single client.
3. The sync client: pending queue, `reject` and `remote`, rebase.
4. Concurrent end-to-end scenarios, then upgrades through Cambium.
5. Validation, which the server also uses to reject changes.

## Decisions waiting

From the specification's open questions and carried over from phase 2:

- **Package boundaries**: `@sapwood/edit` is a separate package, as the specification drafts it (ADR 0029); say if it should move into the core.
- **Reference server scope**: a minimal server of our own is built (ADR 0030); whether to also run the suite against EMF.cloud's Java Model Server is still open.
- **Bindery interface**: whether the TypeScript Bindery interface lives here or in Bindery.
- **Time zone of `EDate` literals**: decided (December 2026). UTC by default, and a `timeZone` option for files written by Java EMF in another zone (ADR 0028).
- **Metamodel export format**: the evolution manifest's exact format, to be agreed with Cambium.
- **EMF baseline**: how behavior changes in later Java EMF releases are tracked.
