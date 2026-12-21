# Running a server

Applications that share models talk to a server over the [Sapwood Protocol](/reference/protocol): they open documents, send changes as change descriptions, receive other clients' changes, and ask for upgrades. Sapwood for Java's **reference server** implements the protocol on Java EMF.

::: warning Not for production as is
The reference server is test infrastructure: the conformance and end-to-end suites start it. It keeps documents in memory or in plain XMI files, has no authentication, and is not hardened for production. Use it to develop and test against, and as the reference for a server of your own.
:::

## Build and start

The server needs Java 17 and Maven. From the repository's `java/` folder:

```bash
mvn install -DskipTests
```

```bash
mvn -pl sapwood-reference-server exec:java -Dexec.args="--port 8080 ../conformance/metamodels/library.ecore"
```

The arguments are the options below, then the `.ecore` files of the metamodels it serves. Port 0 picks a free port.

## Options

| Option | What it does |
|---|---|
| `--port <n>` | The WebSocket port the protocol is served on |
| `--document <uri> <file.json>` | Loads an emfjson document at start, under that URI |
| `--http-port <n>` | Also serves the HTTP fallback: `GET /resource?uri=…` loads (optionally `&version=`, `&nsURI=`, `&hash=`), `POST /change` saves, `POST /upgrade` upgrades |
| `--store <dir>` | Keeps documents as plain XMI files in a folder, with their IDs as `xmi:id`s, and loads those already there at start |
| `--validate` | Rejects a change that adds a validation error the document didn't have |
| `--evolution <class> <model dir>` | Loads a Cambium model evolution, so the server can upgrade older documents |
| `--conformance <dir>` | Turns on the live oracle: `POST /oracle` runs a conformance scenario on Java EMF and answers with its trace |

With `-Dsapwood.trace=true` the server prints every connection and message to stderr.

## Protocol versions

Every `open` carries the protocol version the client speaks, and the server refuses a major version it doesn't support with an error. Sapwood for TypeScript exports the version it speaks as `PROTOCOL_VERSION` from `@emf-sapwood/sync`. The current version is 0.1.0; [the protocol's specification](/reference/protocol) lists its messages and JSON Schemas.

`open` also carries the client's metamodel namespace URI and hash. If the server's document is newer, it answers `upgrade-required`; a different hash for the same namespace URI is an error, since one side holds an unpublished or altered metamodel. So two sides never edit one document against different metamodels.

## Upgrades

With `--evolution`, the server runs Cambium to upgrade a document written with an older version of a model, one version at a time, and returns Cambium's report. Clients ask for an upgrade with `client.upgrade(uri)` for a document the server holds, or `client.upgradeDocument(document)` for one sent with the request; over HTTP, with `POST /upgrade`. The TypeScript runtime never migrates models itself. [Publishing models](./publishing-models) covers where the evolution comes from.

## Connecting a client

```ts
import { SyncClient, webSocketTransport } from "@emf-sapwood/sync";

const socket = new WebSocket("ws://localhost:8080/");
await new Promise((resolve) => socket.addEventListener("open", resolve));
const client = new SyncClient(webSocketTransport(socket), resourceSet);
const synced = await client.open("library.json", { nsURI: "http://example.org/library/1.0" });
```

See [`@emf-sapwood/sync`](/packages/sync) for offline work, the local cache and conflict handling.
