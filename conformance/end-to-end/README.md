# End-to-end scenarios

Scripted clients of `@emf-sapwood/sync` against the Java reference server. These scenarios are run, not recorded: the server, which applies every change with Java EMF's change model, is the oracle. They live outside `scenarios/` because the trace recorder runs every file there. The runner is `packages/sync/test/end-to-end.test.ts`; it starts the server and is skipped without a Java build (see `packages/sync/README.md`).

Each client's messages are held both ways, so a scenario decides when a change reaches the server and when a client hears the answer, and every run takes the same course.

```json
{
  "id": "end-to-end/conflict-rebased",
  "description": "What happens, in a sentence or two.",
  "metamodel": "metamodels/library.ecore",
  "initial": [{ "new": "Library", "values": { "name": "City" } }],
  "clients": ["a", "b"],
  "steps": [],
  "final": [{ "object": "/", "feature": "name", "value": "Village" }]
}
```

- **`metamodel`**: `metamodels/library.ecore` or `metamodels/validation.ecore`, the metamodels the server loads. The server runs with `--validate` (ADR 0040), so a change that adds a validation error is rejected.
- **`initial`**: the resource's root objects, added by a client of its own before the scenario's clients open the resource.
- **`nsURI`** (optional): the metamodel version the resource starts at, from the Shelf lineage in `metamodels/evolution` (ADR 0036). Every client opens with it, and new objects are made from it. Without it, the library metamodel.
- **`clients`**: names, or `{ "name": "a", "knows": [nsURI, …] }` for a client whose resource set knows these Shelf versions too.
- **Values**: plain JSON for attributes; `{ "new": "Book", "values": { … } }` for a new object, made once so a re-executed command adds the same one; `{ "ref": "//@shelves.0/@books.1" }` for an object in the client's resource, by containment path when the step runs. A command's target and references are then found again by their IDs each time it is re-executed, so it applies to the same objects after a remote change or an upgrade, and can no longer execute if one is gone.

| Step | Meaning |
| --- | --- |
| `{ "client": "a", "execute": { "kind": "set", "target": "/", "feature": "name", "value": "Town" } }` | Executes a command locally. Kinds: `set` (`value`), `add` (`values`, optional `index`), `remove` (`values`), `move` (`value`, `index`), and `addRoots` (`values`, no `target`), which adds root objects to the resource. `canExecute: false` expects `execute` to refuse it. |
| `{ "client": "a", "send": true, "replies": ["ack"] }` | Lets the client's held messages reach the server and waits for the answers to its changes, which stay held. |
| `{ "client": "a", "receive": ["ack", "remote"] }` | Waits until these messages, in this order, have arrived first, and hands them to the client; any that arrived after them stay held for a later step. |
| `{ "settle": true }` | Lets every message through until no client has anything pending. |
| `{ "client": "a", "expect": [{ "object": "/", "feature": "name", "value": "Town" }] }` | Checks values; without `client`, on every client. References are `{ "ref": path }`. |
| `{ "client": "b", "dropped": ["cannot-execute"] }` | The reasons of the commands the client has dropped so far. |
| `{ "client": "b", "pending": 1 }` | How many commands wait for the server. |
| `{ "client": "a", "upgrade": { "target": nsURI }, "steps": 2, "problems": 0 }` | Upgrades the server's document through Cambium and checks the report's step and problem counts. |
| `{ "client": "b", "reopen": true }` | After `upgrade-required`, lets the client's own `open` through, with anything held before it, and hands it the snapshot. |
| `{ "open": "c", "knows": [nsURI], "nsURI": nsURI, "hash": "…", "error": "…" }` | A client that opens the resource now: it joins the scenario, or with `error`, the open must fail with that text. |
| `{ "client": "a", "nsURI": nsURI }` | The metamodel version of the client's resource; without `client`, of every client's. |
| `{ "client": "b", "disconnect": true, "flush": true }` | The client loses its connection and works offline (ADR 0045). With `flush`, what it sent so far reaches the server and is answered first, but the answers are lost. |
| `{ "client": "b", "reconnect": true, "answer": "delta" }` | A new connection: the client opens the resource again from its last version and hears the answer, `delta` or `snapshot`. |
| `{ "client": "b", "reload": true }` | The client's page is closed and opened again without a network: what it wrote to its local cache is flushed, its connection is closed, and a new client starts from the cache, offline, with the pending commands (ADR 0052). Every client keeps a cache. |

After the last step every message is let through, and each client, and a client that opens the resource afresh, must hold the same document at the same version; then `final` is checked on every client.
