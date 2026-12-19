# 0064. Listing a folder

Status: accepted (December 2026).

## Context

A `URIHandler` reads, writes, checks and deletes one URI at a time (ADR 0050). Some callers need to know what is stored in a folder without knowing the names first:

- Bindery keeps attachment content beside a document, one file per digest in `<document>.attachments/`, and removes the files no value uses any more. In the browser it can't find them without listing the folder.
- Tessera's journal folder (ADR 0056) is read from names a caller supplies (`TesseraStoreOptions.journalFiles`) because no handler could list it.

The storages differ: the Origin Private File System and IndexedDB can enumerate what they hold, a web server has no standard way to, and a file the user picked has no folder at all.

## Decision

- `URIHandler` gains an optional `list(folder: URI): Promise<URI[]>`. Optional, so a handler whose storage can't list leaves it out, and callers test for it (`handler.list !== undefined`) rather than catching a failure. Existing handlers written by others stay valid.
- `folder` is the folder's URI, with or without its closing `/`. The answer is the URIs of the files stored directly in it: the folder's URI followed by each file's name, escaped as a URI segment, so each can be passed to `read` and `delete` as it is. What is stored in folders below it is left out, and folders themselves aren't listed. The answer is sorted, so it is the same on every run. A folder with nothing in it, or that doesn't exist, lists as empty.
- `MemoryURIHandler` (core) lists the URIs it holds that start with the folder's and have no further `/`. `OPFSURIHandler` lists the directory's file entries. `IndexedDBURIHandler` lists the keys under the folder's prefix; it reads every key and filters, because a key range needs the factory's `IDBKeyRange`, which the handler isn't given. `HttpURIHandler` has no `list`.

## Consequences

- The handlers' shared test suite checks listing for every handler that offers it, including file names that need escaping, and that `http` offers none.
- `IndexedDBURIHandler.list` reads all keys of its object store, so it is as slow as the store is large. A store shared by many documents may want one object store per app; a key range can come later if it matters.
- `TesseraStore` could take its journal's file names from `list` when its handler offers it. That is left for a change of its own.
