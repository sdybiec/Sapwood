# 0045. Offline replay in the sync client

## Context

Phase 3's sync scope includes offline replay (the specification's roadmap: "open, change, rebase, offline replay, metamodel handshake"). The sync client (ADR 0031) had no answer to a lost connection: it kept sending into a dead transport, and a change on its way when the connection dropped was neither known to be applied nor sent again.

A change on its way is the hard case. The server may have applied it before the connection was lost, with its `ack` lost too; executing the command again would then apply it twice (a second book in a list). The client cannot tell from its own state.

## Decision

- **Working offline:** `SyncClient.disconnect()`, or a transport that reports it closed (`Transport.onClose`, wired by `webSocketTransport` to the socket's `close` event), leaves the client offline. Commands still execute locally and wait in their resources' queues; nothing is sent. `connected` says which. Upgrades need a connection and are refused offline; a document upgrade waiting for its answer is rejected.
- **Reconnecting:** `reconnect(transport)` continues over a new connection. Each open resource is opened again with the last version the server confirmed (and its nsURI and hash). A resource still being opened is opened afresh.
- **Transaction IDs name their client:** a transaction ID is `clientId:n`, with `clientId` from `SyncClientOptions` or a random UUID, so IDs of different clients never match.
- **The server's history records them:** each entry of the reference server's history keeps the transaction ID of the change that made it, and `delta` gives it: `changes: [{ version, change, transaction? }]`. This is the protocol's only change, and an optional field.
- **The answer to a reconnect's open:**
  - `delta`: the client takes its pending commands out, applies the server's changes in order and re-executes the pending commands on top, as for any rebase. A change whose transaction ID is that of the command on its way when the connection was lost is ours: that command leaves the queue instead of running again. Otherwise it is sent again.
  - `snapshot`, when the server no longer has the changes since our version (as after a restart from its XMI store, ADR 0041): the document replaces ours and the pending commands are re-executed on it, except the one on its way when the connection was lost, which is reported to `onDropped` with the new reason `unconfirmed`, because the server cannot say whether it applied it.
- **Messages from an old connection** are ignored once the client has moved to another.

## Consequences

- Two end-to-end scenarios run against the reference server: `offline-replay` (commands made offline are sent on top of another client's change) and `offline-change-taken` (a change applied before the connection was lost is recognized and not applied twice).
- An `unconfirmed` command is the application's to redo or not. Keeping the transaction IDs in the server's store too would let a restarted server answer with a `delta`; the reference server does not.
- The pending queue lives in memory: a closed tab loses it. Persisting it is the local cache's work (the specification's browser storage), a later phase. Done in phase 4: ADR 0052.
