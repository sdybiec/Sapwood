# @emf-sapwood/storage

Storage for **Sapwood for TypeScript**: `URIHandler`s that keep resources on a web server, in the browser's Origin Private File System, or in IndexedDB. It needs only `@emf-sapwood/core`. One model. Every platform.

Status: phase 4. The in-memory handler and the `URIHandler` interface are in the core.

```ts
import { ResourceSet } from "@emf-sapwood/core";
import { HttpURIHandler, IndexedDBURIHandler, OPFSURIHandler } from "@emf-sapwood/storage";

const set = new ResourceSet();
set.uriConverter.handlers.push(
  new HttpURIHandler({ headers: () => ({ authorization: `Bearer ${token()}` }) }),
  new IndexedDBURIHandler(), // idb:/projects/library.json
  new OPFSURIHandler(), // opfs:/projects/library.xmi
);

const resource = set.createResource("opfs:/projects/library.xmi");
await resource.load();
```

| Handler | URIs | Content type | Runs on |
| --- | --- | --- | --- |
| `HttpURIHandler` | `http:`, `https:` (or the schemes given) | From the response; sent with a `PUT` | Browsers, Node.js, workers |
| `IndexedDBURIHandler` | `idb:` (any URI of the scheme) | Kept with the bytes | Browsers |
| `OPFSURIHandler` | `opfs:` with an absolute path | Not kept; the format is found by the file's extension | Browsers |

See [ADR 0050](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0050-storage-handlers.md).
