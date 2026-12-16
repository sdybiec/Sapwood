# 0030 · The reference server, first for a single client

## Context

Phase 3 needs a server that speaks the Sapwood Protocol on Java EMF, so changes recorded by Sapwood for TypeScript can be applied by Java EMF's change model and sent on to other clients. The specification lists the messages and the editing sequence but leaves the server's scope open: a minimal server of our own, or also EMF.cloud's Java Model Server. It does not fix the JSON shape of the messages.

## Decision

- **A minimal server of our own.** `sapwood-reference-server` is one `ReferenceServer` class on Java-WebSocket 1.6.0, over a `Workspace` in `sapwood-java`. Running the suite against EMF.cloud's Java Model Server stays an open question.
- **Workspace** (`dev.sapwood.protocol.Workspace`): one resource set; each resource an emfjson resource whose objects have UUIDs, written as `"@id"` (emfjson-jackson's `OPTION_USE_ID`, ADR 0008). Every applied change increments the resource's version, and the workspace keeps each change with what it touched, as `id/feature` for each feature of a model object and `/contents` for the resource's roots.
- **Changes are forward descriptions.** A client sends the change that takes the resource from its base version to the client's state: applying it with `ChangeDescription.apply()` makes the change. A client that recorded with a change recorder gets it with `applyAndReverse()`. The document is read at `<resource URI>.change`, so references to model objects read `lib.json#<id>`. Objects the change brings in carry their `"@id"` and keep it on the server.
- **Conflicts** follow the specification's editing sequence: a change made against an older version is applied when nothing it touches was touched since; otherwise it is rejected with reason `conflict`, and the diagnostics name each `id/feature`. A change the server cannot read, or one that names objects outside the resource, is rejected with reason `validation`; a change to a resource the client has not opened, with reason `permission`.
- **Messages** are JSON objects with a `type`. Every message about a resource carries its `uri`.

  | Message | Fields |
  | --- | --- |
  | `open` | `uri`, `version` (optional, last known), `nsURI` (optional) |
  | `snapshot` | `uri`, `version`, `document` (emfjson with `@id`) |
  | `delta` | `uri`, `version` (current), `changes`: `[{ version, change, transaction? }]`; `transaction` is the ID the client gave the change, when it gave one (ADR 0045) |
  | `change` | `uri`, `transaction`, `base`, `change` |
  | `ack` | `uri`, `transaction`, `version` |
  | `reject` | `uri`, `transaction`, `reason`, `diagnostics` (strings) |
  | `remote` | `uri`, `version`, `change`, `author` |
  | `close` | `uri` |
  | `error` | `message` |

  `error` is new: the server's answer to a message it cannot handle (not JSON, an unknown type, missing fields, an unknown `nsURI`). `delta` is sent when the client names a version whose later changes the server still has, even if there are none; otherwise `snapshot`.
- **Reading resource changes.** `ChangeFormat` now finds the resource a change to a resource's contents names, by its URI in the resource set. Reading uses the `"@id"` option, so documents with IDs and without both read; no recorded trace changed.

## Consequences

- Eight end-to-end tests run Java EMF clients against the server over a real WebSocket: snapshot, ack and remote with the same model and IDs on all sides, a stale change applied, a conflict rejected, delta on reopen, close, and the three rejections or errors.
- Not done: the HTTP fallback for load and save; the metamodel hash on `open` (only an unknown `nsURI` is refused); storage other than memory (`--document` loads emfjson files at start); `upgrade-required`, `upgrade` and `upgraded`; validation beyond reading the change. Sapwood for TypeScript does not speak the protocol yet: that is the sync client.
- Changes are kept for as long as the server runs, so every `delta` can be answered.
