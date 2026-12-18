# @emf-sapwood/storage

Storage for **Sapwood for TypeScript**: `URIHandler`s that keep resources on a web server, in the browser's Origin Private File System, in IndexedDB, or in files on the user's own computer. It needs only `@emf-sapwood/core`. One model. Every platform.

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
| `LocalFileHandler` | `local:`, for files the user picks | Kept for an uploaded file; otherwise found by the file's extension | Browsers |

See [ADR 0050](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0050-storage-handlers.md).

## Local files

`LocalFileHandler` opens and saves files on the user's computer: with the File System Access API where the browser has it, and with upload and download elsewhere. Each file gets a `local:` URI ending in its own name, so its format is found by its extension.

```ts
const files = new LocalFileHandler();
set.uriConverter.handlers.push(files);

// From a click handler:
const uri = await files.open({ types: [{ description: "Library", accept: { "application/xmi": [".xmi"] } }] });
if (uri !== null) {
  const resource = set.createResource(uri);
  await resource.load();
  // ... edit, then write it back in place (or download it where the browser cannot):
  await resource.save();
}

const target = await files.saveAs({ suggestedName: "library.xmi" });
```

A file from a picker is saved in place, after the browser's permission prompt if needed. An uploaded file, or a new file where there is no save picker, is saved by downloading it. `add(handleOrFile)` takes a handle or file from drag and drop, or a handle the app kept in IndexedDB; `handle(uri)` returns it. `delete` only forgets a file. See [ADR 0057](../../docs/decisions/0057-local-files.md).

## Tessera stores

`TesseraStore` reads a model Tessera partitioned, from any handler that serves the store's folder. Partitions load as they are reached; the store is never written.

```ts
import { xmiFormat } from "@emf-sapwood/xmi";
import { TesseraStore } from "@emf-sapwood/storage";

set.resourceFormats.register("xmi", xmiFormat);
set.packageRegistry.register(LibraryPackage);
const store = await TesseraStore.open(set, "https://models.example/library", "r"); // the root's ID
const branch = await store.getAt(store.root, "branches", 57); // loads that branch's partition only
const shelves = await store.get(branch, "shelves"); // loads every shelf's partition
```

Pass `journalFiles` to read a save Tessera committed but did not finish as Tessera would. See [ADR 0056](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0056-reading-tessera-stores.md).
