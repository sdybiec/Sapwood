# Phase 3 · Editing and the reference server — status

Scope (specification, Roadmap): the editing domain with commands, the command stack and validation; the Java reference server with the Sapwood Protocol's messages and Cambium upgrades; the sync add-on with its pending queue and rebase; end-to-end runs of the conformance suite against the server.

Gate: end-to-end and rebase scenarios pass against the server.

**Gate passed on 2026-12-17**, declared by the user. Twelve end-to-end scenarios run the sync client against the Java reference server in CI: concurrent edits, conflicts and rebase (with three clients, one rebasing twice), commands queued behind remote changes and dropped, new objects with IDs, a change rejected by validation, upgrades through Cambium and the version and hash handshake, and offline replay. 591 TypeScript tests and the Java suite pass; the conformance suite holds 234 scenarios recorded on Java EMF 2.44.0. Sapwood for Java 0.1.0 is on Maven Central, and Cambium writes the evolution manifest. Still open, carried to phase 4: the reference server's intermittent stall (a client's first message now and then gets no answer; diagnostics in place, cause unknown).

Phase 2 is complete; see [phase-2.md](phase-2.md). Phase 4 is next; see [phase-4.md](phase-4.md). This table tracks what phase 3 adds. An item is done when its scenarios are recorded on Java EMF, or run against the reference server, and pass.

| Item | Package | Status | Evidence |
| --- | --- | --- | --- |
| Commands: `SetCommand`, `AddCommand`, `RemoveCommand`, `MoveCommand`, `ReplaceCommand`, `DeleteCommand`, `CompoundCommand`, with undo by recording | `edit` | Done | `edit/set-command`, `edit/list-commands`, `edit/can-execute`, `edit/delete-command`; execute recorded on EMF.Edit 2.25.0, undo and redo on Java EMF's change model (ADR 0029) |
| Command stack: linear undo and redo, save point for `isModified`, listeners; read-only resources | `edit` | Done | `edit/command-stack`, `edit/can-execute`; resources loaded read-only are read-only to the domain (unit tests) |
| Validation: `EValidator` registry, built-in multiplicity, type, containment and unique-ID checks, `Diagnostic` trees | `validation` | Done | `validation/multiplicity`, `validation/references`, `validation/ids-and-keys`, `validation/order`, `validation/unpaired-opposites` and `validation/wrong-type` recorded on Java EMF; constraints in TypeScript per class (unit tests; ADR 0033). Data value checks need extended metadata, which Sapwood leaves out. With `--validate` the server rejects a change that adds a validation error, as `validation` (ADR 0040; `end-to-end/validation-rejected`) |
| Reference server: a `ResourceSet` per workspace, resource versions, WebSocket transport with HTTP fallback | Java | Done | `Workspace` and `ReferenceServer` with end-to-end tests over a real WebSocket (ADR 0030); HTTP fallback for load and save (ADR 0035); storage in memory, or as plain XMI files with `--store` (ADR 0041) |
| Protocol messages: `open`, `snapshot`, `delta`, `change`, `ack`, `reject`, `remote`, `close` | Java, `sync` | Done | Server side with an `error` message (ADR 0030); TypeScript side in `@emf-sapwood/sync` (ADR 0031) |
| Identity: UUIDs on creation in synchronized resources; changes refer to objects by resource URI and ID | `sync` | Done | New objects keep their IDs on every client and the server (`packages/sync/test/server.test.ts`, ADR 0031) |
| Sync client: pending queue, resend, rebase by re-executing commands | `sync` | Done | `SyncClient` with unit tests and four end-to-end tests against the Java server (ADR 0031); offline replay with `disconnect` and `reconnect` (ADR 0045) |
| Upgrades through Cambium: `upgrade-required`, `upgrade`, `upgraded`; the version handshake on `open` | Java, `sync` | Done | Done on Cambium 2.1.1 with a Shelf test lineage, IDs kept (ADR 0036): the server, and `@emf-sapwood/sync` (rejects an older open, opens again after another client's upgrade and re-executes pending commands, `upgrade` and `upgradeDocument`), run end to end; and the metamodel hash on `open`, the same in both runtimes (ADR 0038, `protocol/metamodel-hash*`); end-to-end scenarios `upgrade-reaches-others` and `upgrade-handshake` |
| Live oracle: any scenario run against Java EMF through the server on demand | Java | Done | `POST /oracle` with `--conformance`; `SAPWOOD_ORACLE` points the TypeScript harness at it. The server's tests check that every scenario gets the trace the recorder wrote, and CI runs the whole TypeScript suite against it (ADR 0039) |
| End-to-end runs: interchange and change descriptions across the wire, concurrent scripted clients | conformance | Partly | The gate. Twelve scenarios in `conformance/end-to-end` (concurrent features, conflict and rebase, three clients renaming at once with a rebase twice over, adds to one list, a command queued behind a remote change, a dropped command, new objects with IDs, a change rejected by validation) two for upgrades (another client's pending command re-executed on the upgraded document; the version and hash handshake) and two for offline replay (commands made offline sent on top of another client's change; a change applied before the connection was lost recognized by its transaction ID) run against the Java server in CI (ADR 0032, 0036) |

Carried over from phase 2:

| Item | Package | Status | Evidence |
| --- | --- | --- | --- |
| Code generator input: `.genmodel` and Cambium's evolution manifest | `codegen` | Done | The manifest format (ADR 0042): Sapwood for Java writes it from Cambium's evolution, with dependent packages declared per model version, and `generateEvolution` reads it, checks every package's hash, generates the newest model version's root and dependent packages as one npm package and embeds every package's metamodel. `.genmodel` input reads prefixes, copyright text and feature properties (ADR 0043). Generated packages are listed by their `.genmodel`, model versions carry their file extension and content type, and the writer checks the version order. Classes may extend classes of another of the model's packages (ADR 0044). Package files from other jars and bundles are copied beside the manifest. Cambium's `emodel:write-manifest` goal (Cambium PR 57, December 2026) writes the manifest on every build of a model project, through Sapwood for Java's writer on the project's classpath; a model project can use it once `sapwood-java` is on Maven Central |
| Objects brought back by undo or redo get their IDs back | `change`, `sync` | Done | Synchronized resources generate IDs and restore them on return; changes carry `"@id"` (ADR 0031) |

## Order of work

1. Commands and the command stack, because every user edit goes through them and the sync client re-executes them on rebase.
2. The reference server and the protocol messages, first for a single client.
3. The sync client: pending queue, `reject` and `remote`, rebase.
4. Concurrent end-to-end scenarios, then upgrades through Cambium.
5. Validation, which the server also uses to reject changes.

## Decisions waiting

From the specification's open questions and carried over from phase 2:

- **Package boundaries**: decided (December 2026). `@emf-sapwood/edit` stays a separate package (ADR 0029, ADR 0034).
- **Validation's package**: decided (December 2026). Validation is its own package, `@emf-sapwood/validation`, on the core alone (ADR 0047).
- **Reference server scope**: decided (December 2026). The minimal server of ADR 0030; EMF.cloud belongs to the later Model Hub adapter (ADR 0034).
- **Bindery interface**: decided (December 2026). It lives in Bindery; Sapwood ships the storage handlers (ADR 0034).
- **UTC on the wire**: decided (December 2026). Protocol messages write dates in UTC; the server's emfjson mapper is fixed to UTC (ADR 0034).
- **Time zone of `EDate` literals**: decided (December 2026). UTC by default, and a `timeZone` option for files written by Java EMF in another zone (ADR 0028).
- **Metamodel export format**: settled in ADR 0042 (December 2026). Cambium's build writes the manifest and ships it in the model's artifact; both sides are built (Cambium's `emodel:write-manifest` goal).
- **EMF baseline**: decided (December 2026). Pinned, with a weekly canary on the newest releases; a newer behavior becomes the baseline (ADR 0046).
