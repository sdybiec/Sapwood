# 0056. Reading Tessera stores

Status: accepted (December 2026).

## Context

Phase 4 brings partitioning with Tessera: a large model is split into many resources, so the browser loads only the partitions an editor needs, and cross-partition references are proxies resolved on demand. The specification proposed a target to confirm with benchmarks: open a model of a million objects by loading under 5% of it.

A Tessera store (Tessera 2.5) is a folder. Each partition is an XMI file under `partitions/`, named after its root object's XMI ID, case-safely (an upper-case letter as `~` and the letter, `~` as `~~`). Partitions refer to each other by `href`, relative to the partition, through proxy-resolving containment and ordinary cross-references. Beside them Tessera keeps sidecars for itself (a catalog, a reverse-reference index and a location index, in 256 shards each), and from 2.5 a `journal/` folder: a save stages its writes there, commits them with one journal file ending in `END <n>`, then applies them, and the next open of the store applies any committed journal a stopped save left.

Writing a store means Tessera's maintenance: moving objects between partitions, rewriting the references to them, the sidecars, the journal and its conflict checks.

## Decision

- **Read only** (decided with the user). `TesseraStore.open(resourceSet, base, rootId)` in `@emf-sapwood/storage` loads the root partition, and the others load through the resource set's own asynchronous resolution as they are reached (ADR 0004): `store.get(object, feature)` resolves a feature, and `store.getAt(object, feature, index)` loads only the partition of one element of a list. `store.unload(partition)` frees one; its objects become proxies that load it again. Edits go to a server, where Tessera saves them, as Cambium runs there.
- **Committed journals are read through**, as Tessera's open applies them: given the names of the files in `journal/` (a URI handler cannot list a folder), the reader serves each target a committed journal wrote from its staged file, oldest save first. A journal without its `END` line is ignored, as Tessera discards it. Without the names, the partitions are read as stored, as plain Java EMF reads them.
- **No location index.** Tessera rewrites the references to an object that moved when it saves (recorded: the `moved` store), so the files' own `href`s find every object, and the reader needs none of the sidecars.
- **Tessera is the oracle** (decided with the user). The Java harness writes three stores with Tessera 2.5.0 from Maven Central (2.6.0 is not published there yet): `basic`, `moved` (a writer moved to another branch's partition) and `journal` (a save stopped right after its commit, taken as a snapshot of the store at that moment). For each it records what Tessera reads from a copy, journal applied, and what plain Java EMF reads. The TypeScript reader must read the same, with and without the journal. The stores are written under a fixed base URI, `http://sapwood.example/tessera/<name>`, so that no machine's folders appear in them; Tessera then writes relative references.
- **The benchmark target is confirmed as written** (decided with the user): a test opens a store of 1,002,101 objects in 1,101 partitions, reaches a book three partitions deep and its author in a fourth, and fails if 5% or more of the objects are loaded. The store is made on demand by a URI handler that writes each partition file when it is read; a second test holds that generator to Tessera, byte for byte, at the size of the recorded `basic` store. It runs with the other tests in CI. It loads 1,024 objects (0.10%) from 4 partitions, in about 40 ms.

## Consequences

- The reader needs the store's packages, a handler that serves the store and the XMI format, and nothing of Tessera's: `@emf-sapwood/storage` gains no dependency, and `@emf-sapwood/xmi` only for its tests.
- A store whose `href`s were written by Tessera 1.1.1 or earlier, under raw IDs, reads the same way, since the reader follows `href`s and only names the root's file itself.
- A reader on a server that applies a journal while the browser reads can see partitions from before and after it, as Tessera documents for any reader: saves are not isolated.
- Writing from TypeScript, eviction under a memory budget and whole-model walks that unload behind themselves are not part of 1.0.
