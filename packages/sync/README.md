# @emf-sapwood/sync

The sync client for **Sapwood for TypeScript**: keeps resources in step with a server that speaks the Sapwood Protocol, such as the Java reference server. One model. Every platform.

Status: phase 4. The client opens resources, sends local commands, applies other clients' changes and rebases, keeps working offline and replays on reconnect, keeps resources and their pending commands in a local cache across reloads, follows upgrades through Cambium, and is run end to end against the Java reference server.

```ts
import { SyncClient, webSocketTransport } from "@emf-sapwood/sync";
import { SetCommand } from "@emf-sapwood/edit";

const socket = new WebSocket("ws://localhost:8080/");
await new Promise((resolve) => socket.addEventListener("open", resolve));
const client = new SyncClient(webSocketTransport(socket), resourceSet);

const synced = await client.open("lib.json", { nsURI: "http://example.org/library/1.0" });
const library = synced.resource.contents.get(0);

// Applies at once; the server hears of it in the background.
synced.execute(() => new SetCommand(null, library, nameFeature, "Town"));
synced.onDropped((dropped) => console.warn(`${dropped.label} was not kept: ${dropped.reason}`));
await synced.whenSynced();
```

- **Commands, not deltas.** `execute` takes a function that builds the command, because a pending command is executed again on top of other clients' changes: give it a new command each time.
- **One change at a time.** Pending commands wait in a queue; the first is sent as a change description from the server's version, the next once the server answers.
- **Rebase.** A change from another client undoes the pending commands, applies the change and re-executes them. A command the server rejects as a conflict is re-executed and sent again, up to `maxRetries` (3); one that no longer passes `canExecute`, or that the server rejects for another reason, is dropped and reported to `onDropped`.
- **IDs.** Objects in a synchronized resource get generated IDs, and changes name them by resource URI and ID, so a new object has the same ID on every client and on the server.
- **Upgrades** (ADR 0036). `open` with an older version than the server's document rejects with `UpgradeRequired`, naming the newer nsURI: open it again with that one. When another client upgrades an open resource, the client hears it through `onUpgradeRequired`; if the resource set has the new version's package, it opens the resource again at that version and re-executes the pending commands on it, dropping those that no longer can. `client.upgrade(uri)` upgrades the server's document and follows it; `client.upgradeDocument(document)` upgrades a document without the server keeping it. Both give Cambium's report.
- **Offline replay** (ADR 0045). When the connection is lost (`disconnect()`, or the transport's `close`), commands still execute and queue. `reconnect(transport)` opens each resource again from the last version the server confirmed, applies the server's changes since then and sends the queue on top. A change that was on its way is recognized in the server's history by its transaction ID (`clientId:n`) and not applied twice; if the server answers with its whole document instead, that change is dropped as `unconfirmed`.
- **Local cache** (ADR 0052). With `new SyncClient(transport, resourceSet, { cache: new IndexedDBSyncCache() })`, every open resource is kept in IndexedDB with the version the server confirmed and its pending commands. A later `open` settles at once from the cached copy, offline too (pass `null` as the transport to start offline), then asks the server for the changes since. A restored command is its recorded change, applied again on top of the server's changes; it is dropped with `cannot-execute` once an object it changes is gone. `flush()` settles once everything is written. `close()` forgets the cached copy, so a page that is only being closed should not call it. `MemorySyncCache` serves tests and runtimes without IndexedDB.
- **Protocol version** (ADR 0067). Every `open` carries `PROTOCOL_VERSION`, the version of the Sapwood Protocol the client speaks (`docs/spec/sapwood-protocol.md`). A server that speaks another version answers with an error, and `open` rejects.
- **Metamodel hash** (ADR 0038). An `open` that names an `nsURI` also carries the metamodel's hash: `OpenOptions.hash`, or else the hash of the package registered at that nsURI. A server whose metamodel differs refuses the open.

The design is in `docs/decisions/0031-sync-client.md`; the messages are in ADR 0030.

## Tests

`npm test` runs unit tests with a scripted server. The end-to-end tests in `test/server.test.ts` start the Java reference server and are skipped unless it is built: run `mvn install -DskipTests` in `java/` first (Java 17 and Maven 3.9). With `SAPWOOD_REQUIRE_SERVER` set, as CI sets it, they fail instead of skipping.
