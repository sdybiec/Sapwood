# End-to-end scenarios

Scripted clients of `@sapwood/sync` against the Java reference server. These scenarios are run, not recorded: the server, which applies every change with Java EMF's change model, is the oracle. They live outside `scenarios/` because the trace recorder runs every file there. The runner is `packages/sync/test/end-to-end.test.ts`; it starts the server and is skipped without a Java build (see `packages/sync/README.md`).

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

- **`initial`**: the resource's root objects, added by a client of its own before the scenario's clients open the resource.
- **Values**: plain JSON for attributes; `{ "new": "Book", "values": { … } }` for a new object, made once so a re-executed command adds the same one; `{ "ref": "//@shelves.0/@books.1" }` for an object in the client's resource, by containment path.

| Step | Meaning |
| --- | --- |
| `{ "client": "a", "execute": { "kind": "set", "target": "/", "feature": "name", "value": "Town" } }` | Executes a command locally. Kinds: `set` (`value`), `add` (`values`, optional `index`), `remove` (`values`), `move` (`value`, `index`). `canExecute: false` expects `execute` to refuse it. |
| `{ "client": "a", "send": true, "replies": ["ack"] }` | Lets the client's held messages reach the server and waits for the answers to its changes, which stay held. |
| `{ "client": "a", "receive": ["ack", "remote"] }` | Waits until these messages, in this order, have arrived, and hands them to the client. |
| `{ "settle": true }` | Lets every message through until no client has anything pending. |
| `{ "client": "a", "expect": [{ "object": "/", "feature": "name", "value": "Town" }] }` | Checks values; without `client`, on every client. References are `{ "ref": path }`. |
| `{ "client": "b", "dropped": ["cannot-execute"] }` | The reasons of the commands the client has dropped so far. |
| `{ "client": "b", "pending": 1 }` | How many commands wait for the server. |

After the last step every message is let through, and each client, and a client that opens the resource afresh, must hold the same document at the same version; then `final` is checked on every client.
