# Changelog

Sapwood for TypeScript: the `@emf-sapwood` packages on npm, all released at one version. Sapwood for Java is versioned on its own; see [`java/RELEASING.md`](java/RELEASING.md). Before 1.0, a minor release may change the API.

## Unreleased

### Added

- **`@emf-sapwood/core`**: `EReference.eKeys`.

### Fixed

- **`@emf-sapwood/core`**, **`@emf-sapwood/xmi`**: references to objects of a reference with `eKeys` are read and written by key, such as `//@departments[name='Sales']`, as Java EMF does, in XMI and emfjson. Reading one failed with "class '…' has no feature '…'", which the XMI reader reported as an unresolved reference, and writing one gave the object's position. `Resource.getEObject` now throws `WrongType` for a path that selects from a single value (`//@cover.0`) or names a list without selecting from it (`//@books`). ADR 0072.

## 0.5.2 (2026-12-23)

A fix release: no package is new. Code that reads recorded changes to a feature map now finds the map's own change instead of its members'.

### Fixed

- **`@emf-sapwood/change`**, **`@emf-sapwood/edit`**: changes to a feature map, and to the features whose values it holds, are applied and undone. A change was recorded twice, once for the feature and once for the map, so undoing even a simple removal failed with "the feature is unique and already has the value". Only the map's change is recorded now, as in Java EMF, so a `ChangeDescription` names the map (such as `books`) and not its members. A contained object that moved between two members, or to another object's map, comes back on undo and goes again on redo, where Java EMF loses it (deviation D10). Writing such a change as emfjson is refused, since emfjson has no form for a feature map. ADR 0070.

## 0.5.1 (2026-12-21)

A fix release: no package is new, and no code needs a change.

### Fixed

- **`@emf-sapwood/change`**, **`@emf-sapwood/edit`**: a recorded change to a many-valued reference that can't be changed but has an opposite, such as a writer's `books` kept by each book's `author`, is applied and undone as Java EMF does: the change to the opposite puts the list back. Undoing a `SetCommand` that moved an object from one owner to another no longer fails with "feature '…' is not changeable". ADR 0068.

## 0.5.0 (2026-12-19)

No package is new. The Sapwood Protocol has its own specification, `docs/spec/sapwood-protocol.md`, with a JSON Schema and a version of its own, 0.1.0 (ADR 0067). One change needs attention: a sync client from 0.4.0 or earlier cannot open resources on a reference server from this release, so update clients with the server. No other code needs a change.

### Changed

- **`@emf-sapwood/sync`**: every `open` carries the protocol version the client speaks, exported as `PROTOCOL_VERSION`. The reference server now refuses an `open` without one, so a client from 0.4.0 or earlier cannot open resources on a server from this release. ADR 0067.

### Added

- **`@emf-sapwood/codegen`**: the generated evolution module (`versions.ts`) gains `allowUpToNewestVersion(registry, { requireNewest })`, which declares the newest model version as the newest an application works with, and on request as the version it requires, so an application built on generated classes refuses newer documents with one call. ADR 0066.
- **`@emf-sapwood/core`**: `EClass.eGroupOf(feature)`, the feature map a feature of the class belongs to, is public. It was internal from 0.3.0, but code outside Sapwood that records or syncs changes, such as Vellum's binding, needs it to tell a feature-map member, which the map stores, from a feature stored on the object.

## 0.4.0 (2026-12-19)

Newer documents are checked as older ones are, handlers can list a folder, and the XMI reader reads references whose opposite is transient again. No package is new. Two behaviors differ: a document newer than every registered version of its family now fails with a `VersionMismatch` instead of an unknown-package error, and `MemoryURIHandler` now lists a folder, so code that checks whether a handler has `list` finds it there (a test that used it as a handler that can't list needs another one).

### Added

- **`@emf-sapwood/core`**: `URIHandler` gains an optional `list(folder)`, the URIs of the files stored directly in a folder, sorted. `MemoryURIHandler` lists. ADR 0064.
- **`@emf-sapwood/storage`**: `OPFSURIHandler` and `IndexedDBURIHandler` list a folder. `HttpURIHandler` doesn't: a web server has no standard way to list one.
- **`@emf-sapwood/core`**: newer documents are checked as older ones are. `PackageRegistry.allowUpTo(nsURI)` declares the newest version of a family an application works with; `Resource.load` refuses a newer document, or one newer than every registered version, with a `VersionMismatch` whose new `direction` is `"newer"`, and the `readOnlyNewerVersions` option reads it read-only when its version is registered. ADR 0066.

### Fixed

- **`@emf-sapwood/xmi`**: a reference whose opposite is transient is read again. The reader left such a reference to its opposite end, which is never written, so a single-valued end with a many-valued transient opposite (a book's `author`, with a writer's derived `books`) came back empty, and a many-valued pair refused the reference. Scenario `xmi/load-transient-opposites`.

## 0.3.0 (2026-12-18)

One new package, two additions to the core, and members that were public by accident now internal. Code that used the core's `internalResolveLoaded`, or any other member listed under Changed, needs a change; nothing else does.

### New packages

- **`@emf-sapwood/jsonforms`**: `jsonSchema`, `uiSchema`, `formData` and `applyFormData` render JSON Forms property editors for Sapwood objects and apply their edits as one undoable command. ADR 0061.

### Changed

- **`@emf-sapwood/core`**: `ResourceSet.internalResolveLoaded(object, feature)` is renamed `resolveLoaded`, and takes a feature or its name.
- Members meant only for a package's own use are no longer in the published types: the core's metaobject hooks and slot accessors, the sync client's `internal…` members, and `settle()` and `ListChange.of` in `@emf-sapwood/change`. ADR 0058.

### Faster

- **`@emf-sapwood/core`**: loading emfjson into dynamic classes takes about a quarter of the time it did: `parseEmfJson` uses `JSON.parse` when that reads every number exactly, filling a containment list with new objects is no longer quadratic, and new objects get their values straight into their slots. ADRs 0062 and 0063.

### Added

- **`@emf-sapwood/edit`**: `FeatureCommand`, the base class of the feature commands, is exported.
- **`@emf-sapwood/codegen`**: the types `CodegenPluginContext` and `CodegenDevServer` are exported.
- **`@emf-sapwood/core`**: `textConversion` and `keepUnknownDataTypesAsText(ePackage)` let an app keep values of data types the runtime has no conversion for as their literal text, instead of having them refused (opt-in; deviation D7 stays the default). ADR 0059.

## 0.2.0 (2026-12-18)

Three new packages, and additions to four others. No export was removed or changed in a breaking way.

### New packages

- **`@emf-sapwood/signals`**: change signals for objects, features and resource contents, stable list values for UI frameworks, batching (per transaction too), `featureSignal` for any signals library, and immutable snapshots on demand. ADRs 0053 and 0054.
- **`@emf-sapwood/react`**: `useFeature`, `useEList`, `useEObject` and `ModelObserverProvider`, on `useSyncExternalStore`. React 18 or later is a peer dependency. ADR 0053.
- **`@emf-sapwood/modelhub`**: `SapwoodModelServiceContribution`, which serves Sapwood resources to EMF Cloud Model Hub 1.0.x, with edits on EObjects, validation and save. ADR 0055.

### Additions

- **`@emf-sapwood/storage`**:
  - `TesseraStore` reads models partitioned by Tessera, loading partitions only as they are reached (a 1-million-object model opens by loading 0.1% of it). ADR 0056.
  - `LocalFileHandler` opens and saves files on the user's computer, with File System Access where the browser has it and upload and download elsewhere. ADR 0057.
- **`@emf-sapwood/sync`**: a local cache (`IndexedDBSyncCache`, `MemorySyncCache`) keeps open resources and their pending commands across reloads, and a client can start offline. ADR 0052.
- **`@emf-sapwood/change`**: `Transactions.observe()` reports when transactions begin and end; its listener type is exported.

## 0.1.0 (2026-12-18)

The first release on npm: `core`, `xmi`, `change`, `storage` (`http(s)`, Origin Private File System and IndexedDB handlers), `validation`, `edit`, `codegen` and `sync`. ADR 0051.
