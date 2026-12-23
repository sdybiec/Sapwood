# Phase 4 · Add-ons and release — status

Scope (specification, Roadmap): the optional add-ons around the core, namely storage handlers and the browser cache, UI bindings, the EMF.cloud Model Hub adapter and partitioning with Tessera, and the npm release of Sapwood for TypeScript.

Gate: version 1.0 published and adopted by a first project.

Phase 3 is complete; see [phase-3.md](phase-3.md). This table tracks what phase 4 adds. An item is done when its scenarios are recorded on Java EMF, or run against the reference server, or covered by tests where no EMF behavior applies, and pass.

| Item | Package | Status | Evidence |
| --- | --- | --- | --- |
| Storage handlers: `http(s)`, the Origin Private File System, IndexedDB (in-memory is in the core) | `storage` | Done | `@emf-sapwood/storage`: `HttpURIHandler`, `IndexedDBURIHandler`, `OPFSURIHandler`, held to one contract by 28 tests and run in headless Chromium (ADR 0050) |
| Local files through the File System Access API, with download and upload elsewhere | storage add-on | Done | `LocalFileHandler` in `@emf-sapwood/storage`; checked in headless Chromium (ADR 0057) |
| Local cache: open resources kept in IndexedDB as emfjson with their server version; reopened without a round trip, then a `delta` | `sync` | Done | `SyncClientOptions.cache` with `IndexedDBSyncCache` or `MemorySyncCache`; `open` settles at once from the cached copy, offline too, then asks for a `delta` (ADR 0052) |
| Persisted pending queue: offline edits survive a closed tab and replay on reconnect | `sync` | Done | Pending commands are kept as their changes and restored as commands that apply them; a change sent before the tab closed is recognized by its transaction ID. End-to-end: `reload-offline`, `reload-unconfirmed`; every scenario runs with a cache (ADR 0052) |
| Reactive bindings: notifications turned into one signal per object and feature; batching at transaction commit | `signals` | Done | `ModelObserver`: versions and listeners per object and feature, `batch`, `batchTransactions` on the change package's new `Transactions.observe`, and `featureSignal` for any signals library (ADR 0053) |
| React bindings: `useEObject`, `useFeature`, `useEList` on `useSyncExternalStore` | `react` | Done | Plus `ModelObserverProvider`; React 18 or later as a peer dependency (ADR 0053) |
| JSON Forms: JSON Schema and UI schema from an `EClass`, form data from an object, form edits applied as commands | `jsonforms` | Done | `jsonSchema`, `uiSchema`, `formData`, `applyFormData`; checked with JSON Forms' own validator and a form rendered with its React renderers, edited and undone (ADR 0061) |
| Snapshots on demand: an immutable, structurally shared snapshot of a subtree | `signals` | Done | `ModelObserver.snapshot(object)`: contained objects as snapshots, other references live; parts in which nothing changed are given back as they were (ADR 0054) |
| Model Hub adapter: the runtime registered as a Model Hub model service (get, edit by command, subscribe, validate, undo, redo, save) | `modelhub` | Done | `SapwoodModelServiceContribution` against Model Hub 1.0.4: models held as emfjson, loaded and saved through Sapwood storage and formats, edits on EObjects recorded by Model Hub as JSON Patch, validation with JSON Pointer paths; tested on `ModelHubImpl` (ADR 0055) |
| Partitioning with Tessera: partition metadata tells the runtime which resource to fetch; cross-partition proxies resolved on demand | `storage` | Done | `TesseraStore`: reads a Tessera store, loading partitions as they are reached and reading through committed journals; read only. Stores written by Tessera 2.5.0 in the Java harness (`basic`, `moved`, `journal`) read as Tessera and plain Java EMF read them. Benchmark in CI: 1,002,101 objects, 0.10% loaded to reach a deep object (ADR 0056) |
| npm release: package metadata, build output, provenance, a release workflow, the public API reviewed for semver | all | Done | 0.1.0 (eight packages), 0.2.0 (eleven, adding `signals`, `react` and `modelhub`) and 0.3.0 (twelve, adding `jsonforms`; `CHANGELOG.md`) published on 2026-12-18, 0.4.0 (the same twelve) on 2026-12-19, 0.5.0 (the same twelve) the same day, and 0.5.1 (the same twelve, a fix release) on 2026-12-21, under `@emf-sapwood`: one version for all packages, `scripts/release/check-packages.mjs` in CI, and `npm-publish.yml` with trusted publishing and provenance (ADR 0051, `RELEASING.md`). A new project installs all twelve at 0.3.0, imports each, edits a model through a JSON Forms schema and undoes it, and runs `sapwood-codegen`; every one carries a provenance attestation, and `npm audit signatures` verifies their registry signatures. The public API was reviewed (ADR 0058): internal members are stripped from the published types, and each package's API is in a report under `api/` that CI checks, so every later change to it shows in review At 0.4.0, a new project installs all twelve, verifies their signatures and attestations, and uses the new `allowUpTo`, newer-document `VersionMismatch` and `MemoryURIHandler.list`. At 0.5.0, ten of them (all but `modelhub` and `react`, which need peer dependencies) install in a new project with verified signatures and attestations, and `PROTOCOL_VERSION`, `EClass.eGroupOf` and the generated `allowUpToNewestVersion` are there. At 0.5.1, the same ten install with verified signatures and attestations, and undoing a `SetCommand` that moves an object between owners of a list that can't be changed but has an opposite puts it back (ADR 0068). |
| Adoption by a first project | — | Partly | Bindery adopts the runtime first, then Vellum (decided); Vellum uses the core, not the sync add-on (ADR 0049). Bindery's browser engines run on the published packages: `web/` (the XMI engine) and `web-vellum/` (the Vellum engine) depend on `@emf-sapwood/core`, `edit`, `storage` and `xmi`, at 0.2.0 from 2026-12-18 and at 0.4.0 from 2026-12-19, with Vellum's binding, and Bindery's CI runs their tests. `web/`'s 61 tests also pass unchanged on 0.5.0 (checked against Bindery main on 2026-12-19; `web-vellum/` needs Vellum's packages built from Vellum's repository and was not run). What remains is moving to 1.0 once it is published |

Carried over from phase 3:

| Item | Package | Status | Evidence |
| --- | --- | --- | --- |
| Performance budgets: the core's size, and emfjson loading against `JSON.parse` | `core` | Done | Size checked in CI: 36.1 KB of 40 KB. emfjson loading went from 6.6–7.5× to 1.3–2.1× the baseline, under 2× in most runs: a `JSON.parse` fast path (ADR 0062), and direct loading of new dynamic objects, checked against loading through features (ADR 0063). The benchmark is not run in CI |
| The reference server's intermittent stall: a client's first message now and then gets no answer | Java | Done | A race in Java-WebSocket 1.6.0 loses a connection's request to write, leaving its answer queued; the server's watchdog sends such frames, and a test recreates the state (ADR 0065). Before: 2 stalls in 29 runs of the server's suite; after: none in 39 |
| CI's Java jobs failing when Maven Central answers 429 (Too Many Requests) | CI | Done | Each job keeps its own Maven cache, so the `java` job no longer downloads its test plugins on every run, and `java/.mvn/maven.config` retries a refused download up to six times, waiting up to two minutes. Seen on 2026-12-15, 2026-12-17 and 2026-12-18; the stall was not seen in CI since 2026-12-15 |

## Order of work

1. Storage handlers, because Bindery, the first adopter, plugs its engines in through the same interface.
2. The npm release setup, on a pre-1.0 version, so Bindery and Vellum can depend on published packages. Done: published from 0.1.0 on (`CHANGELOG.md`). Since ADR 0071, merging a version publishes it, and releases are no longer recorded here.
3. The local cache and the persisted pending queue. Done (ADR 0052).
4. Reactive and React bindings. Done, with snapshots (ADRs 0053 and 0054).
5. The Model Hub adapter. Done (ADR 0055).
6. Partitioning with Tessera, with its benchmark. Done (ADR 0056).
7. The 1.0 release, once the first project has adopted it. Held (December 2026) until Bindery runs on a 0.x release in real use (it is on 0.4.0), so what that turns up can still change the API before semver applies.

## Decisions waiting

From the specification's open questions:

- **npm scope**: decided (December 2026). The packages are published under the npm organization `emf-sapwood`, as `@emf-sapwood/core` and so on.
- **Where storage handlers live**: decided (December 2026). In a storage add-on, `@emf-sapwood/storage`; the core keeps the interface and the in-memory handler (ADR 0050).
- **Bindery engines in the browser**: decided (December 2026). Sapwood follows Bindery's browser specification: an XMI engine on the core, `@emf-sapwood/xmi` and the storage handlers, and a Vellum engine through `@vellum/sapwood`; no EMFStore or CDO engine in 1.0. Bindery may serve picked files with `LocalFileHandler` (ADR 0060).
- **Partitioning target**: decided (December 2026). Confirmed as written: open a 1-million-object model by loading under 5% of it, checked by a benchmark in CI (ADR 0056).
- **Beyond React**: decided (December 2026). 1.0 adds JSON Forms, in `@emf-sapwood/jsonforms` (ADR 0061); other frameworks use `featureSignal`; GLSP and Langium come after 1.0.
- **When to release 1.0**: decided (December 2026). Not yet: 0.x releases continue until Bindery runs on a 0.x release in real use; it moved to 0.4.0 on 2026-12-19.
