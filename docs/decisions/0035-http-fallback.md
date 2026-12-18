# 0035. The reference server's HTTP fallback

## Context

The specification's transport line says the Sapwood Protocol runs over a WebSocket, "with an HTTP fallback for load and save". It names no routes or formats. The fallback is for a client that can't keep a socket open (a script, a test, a network that blocks WebSockets) and only needs to read a resource or submit one change.

## Decision

- The reference server opens a plain HTTP listener on a second port when started with `--http-port n` (or `startHttp` from code). The WebSocket port is unchanged.
- **Load:** `GET /resource?uri=<uri>[&version=<n>][&nsURI=<nsURI>]` answers with the message the WebSocket `open` would send: a `snapshot`, or a `delta` when `version` is given and the history covers it.
- **Save:** `POST /change` takes the body of a WebSocket `change` message (`uri`, `transaction`, `base`, `change`) and answers with its `ack` or `reject`. An accepted change is sent as `remote` to every WebSocket client with the resource open, with `"author": "http"`.
- No subscription is needed to save over HTTP: there is no connection to subscribe. A WebSocket client still has to `open` a resource before changing it.
- Replies are JSON with `Content-Type: application/json`. An `error` message answers with status 400; an unknown route with 404. `ack`, `reject`, `snapshot` and `delta` answer with 200, since a reject is a protocol answer, not a transport failure.
- The fallback shares the server's workspace and its lock, so HTTP and WebSocket changes are ordered and conflict-checked together.

## Consequences

- HTTP clients don't hear of other clients' changes; they poll with `GET /resource?version=n`. Workspace history carries no author, so a polling client gets its own changes back in a delta, and has to skip them by version.
- There's no TypeScript HTTP transport yet. `@emf-sapwood/sync` speaks WebSocket only.
- No authentication, as for the WebSocket: the reference server is a test oracle, not a production server.
