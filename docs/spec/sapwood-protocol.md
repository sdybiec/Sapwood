# The Sapwood Protocol

**Version 0.1.0** · Draft · December 2026

The Sapwood Protocol is how Sapwood implementations exchange models and changes: the change format, the session messages that keep a resource in step between clients and a server, and the metamodel handshake that keeps them on the same metamodel version. It is JSON, defined by this document and a JSON Schema, not by how any one language serializes its classes (principle 2 of the architecture specification).

The architecture specification (`sapwood-spec.md`) covers the implementations; this document covers what passes between them. The Java reference server and `@emf-sapwood/sync` implement it today.

## Protocol version

- The protocol has a semantic version of its own, independent of Sapwood for Java's and Sapwood for TypeScript's (ADR 0067). This document is version **0.1.0**.
- Until version 1.0, a minor version may break compatibility, so two parties speak the same protocol when their versions share the same major and, below 1.0, the same minor. From 1.0, a minor version only adds; a major version breaks.
- Every `open` carries the client's protocol version as `protocol`. A server answers a version it does not speak, or an `open` without one, with an `error` about that resource, and opens nothing.
- The HTTP fallback takes the version as an optional `protocol` query parameter, and checks it when given.
- Each implementation states which protocol versions it speaks: Sapwood for TypeScript exports `PROTOCOL_VERSION` from `@emf-sapwood/sync`, and the reference server has `ReferenceServer.PROTOCOL_VERSION`.
- The protocol becomes 1.0 with Sapwood for TypeScript 1.0.

## Schema

- `protocol/sapwood-protocol.schema.json` defines the session messages; `protocol/change-description.schema.json` defines the change format. Both are JSON Schema 2020-12, beside this document.
- Where the schema and this document disagree, this document wins and the schema is fixed.
- The schema is checked in tests, so it cannot drift from the code: the sync tests check every message the TypeScript client sends, and, in the end-to-end tests, every message the Java reference server sends; a test checks every change description Java EMF wrote in the conformance traces.
- Documents inside messages (`snapshot`, `upgrade`, `upgraded`) are emfjson of the resource's own metamodel, which the schema does not constrain.

## Change format

A change is a Java EMF `ChangeDescription` (`http://www.eclipse.org/emf/2003/Change`) written as emfjson, as recorded on Java EMF by the `change/emfjson` scenarios (ADR 0022):

- `objectChanges` as `{ key, value }` entries: the changed object, then its feature changes, each with `featureName`, then `dataValue`, `set` only when false, `referenceValue`, `listChanges`.
- A list change with `kind` unless it is `ADD`, then `dataValues`, `index`, `moveToIndex` unless 0, `referenceValues`.
- `objectsToAttach` in full, as contained objects; references to them stay inside the document.
- `resourceChanges` with `resourceURI` and `listChanges`.
- Not written: `objectsToDetach` and the value of a many-valued feature. A reader works them out from the model.
- Dates are written in UTC, whatever zone either side runs in (ADR 0034).

In a session, changes are written with emfjson's ID option: every object carries `"@id"`, its ID, or `null` when it has none, so objects a change brings in keep their IDs on every side.

### Identity rules

Objects in synchronized resources must have IDs (UUIDs by default, generated on creation). Change descriptions refer to objects by resource URI plus ID, never by path fragment.

## Session messages

Transport is a WebSocket carrying one JSON object per frame. Every message has a `type`, and every message about a resource carries its `uri`.

| Message | Direction | Content |
| --- | --- | --- |
| `open` | client → server | resource URI, protocol version, last known version (or none), metamodel nsURI and hash |
| `snapshot` | server → client | resource in emfjson, current version |
| `delta` | server → client | changes since the client's version, when the server still has them, each with the transaction ID its client gave it |
| `upgrade-required` | server → client | resource URI, the document's newer metamodel nsURI |
| `upgrade` | client → server | resource URI, the document (or none, for the one the server holds), target nsURI (default: newest) |
| `upgraded` | server → client | upgraded document and its nsURI, new version if the server holds it, Cambium migration report (steps and problems) |
| `change` | client → server | client transaction ID, base version, change description |
| `ack` | server → client | transaction ID, new version |
| `reject` | server → client | transaction ID, reason (`conflict`, `validation`, `permission`), diagnostics |
| `remote` | server → client | version, change description, author |
| `close` | client → server | resource URI |
| `error` | server → client | why a message could not be handled, and the resource URI when it is about one |

### Editing sequence

1. The client runs a command locally; the UI updates at once, and the change description joins a pending queue.
2. The client sends `change` with the version it started from.
3. If the base version is current, the server applies the change, increments the version and replies `ack`. It sends `remote` to every other subscriber.
4. If the base is stale, the server checks whether the change touches any object and feature changed since that base. If not, it applies the change as in step 3.
5. If it does, the server replies `reject` with reason `conflict`. A server that validates changes rejects an invalid one with reason `validation`.
6. On `remote` or `reject`, the client undoes its pending changes, applies the server's changes and re-executes its pending commands (commands, not recorded deltas), then resends. A command that no longer passes `canExecute` is dropped and reported to the user.
7. Offline, commands still run and queue. On reconnect the client opens each resource again from the last version the server confirmed and rebases its queue on the `delta`, finding a change of its own that the server applied before the connection was lost by its transaction ID (ADR 0045).

### Version handshake

- `open` carries the client's nsURI and metamodel hash. If the server's document is newer, it replies `upgrade-required` with the target version; the client fetches that metamodel and the upgraded snapshot. If the client's is newer, the server answers with an error: a client upgrades the server's document with `upgrade`, never as a side effect of `open`.
- When the server upgrades a document it holds, every other client with it open gets `upgrade-required` and has to open it again (ADR 0036).
- A different hash for the same nsURI is an error: one side holds an unpublished or altered metamodel.
- Pending offline changes recorded against the old version are not migrated. After the upgrade, the client re-executes its pending commands against the new version by feature name, and reports those that no longer apply, as in a rebase.

## Metamodel hash

A metamodel's hash is `sha256:` followed by the lowercase hex SHA-256 of its canonical form in UTF-8: the conformance suite's canonical tree written as compact JSON, independent of file formatting and location. ADR 0038 defines the canonical form; both runtimes compute the same hash.

## Evolution manifest

A model evolution's versions are shared as a plain evolution manifest: the model versions in order, each with its packages, their `.ecore` (or `.genmodel`), nsURI and hash, and its file types. Cambium's `emodel:write-manifest` goal writes it; ADR 0042 defines the format.

## HTTP fallback

For a client that cannot keep a socket open, a server may offer load, save and upgrade over plain HTTP, answering with the same messages as JSON (ADR 0035):

- `GET /resource?uri=<uri>[&version=<n>][&nsURI=<nsURI>][&hash=<hash>][&protocol=<version>]` answers as `open` would: `snapshot`, `delta`, `upgrade-required` or `error`.
- `POST /change` takes the body of a `change` message and answers with its `ack` or `reject`. An accepted change is sent as `remote` to every WebSocket client with the resource open, with `"author": "http"`.
- `POST /upgrade` takes the body of an `upgrade` message and answers with `upgraded`.
- An `error` answers with status 400, an unknown route with 404; every other message with 200, since a reject is a protocol answer, not a transport failure.

## Not part of the protocol

The reference server's live oracle (`POST /oracle`, which runs a conformance scenario on Java EMF) is test infrastructure, not part of the protocol.
