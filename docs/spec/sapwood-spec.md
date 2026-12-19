# Sapwood: architecture and TypeScript runtime specification

Draft of Dec 10, 2026 · Scott Dybiec

> Exported from the working draft in Claude Docs. Edit here from now on, or re-export after editing the doc.

## Vision: EMF as a cross-platform modeling architecture

Sapwood turns EMF from a Java runtime dependency into a cross-platform modeling architecture. Ecore defines the model, a portable protocol defines changes, and Java and TypeScript provide interoperable implementations of the required semantics. That keeps most of EMF's value while opening it to browser-based, mobile and offline-first applications.

### Three layers, each defined once

| Layer | Defined by | Role |
| --- | --- | --- |
| Model | Ecore metamodels (`.ecore`), versioned with Cambium | What the data is. Unchanged from EMF. |
| Changes | The Sapwood Protocol: a language-neutral format for changes, synchronization and metamodel versions | How models change, travel and merge between implementations. |
| Semantics | Interoperable implementations: Java (EMF itself plus a protocol adapter), TypeScript (this runtime), later others such as Swift or Kotlin | Each implements the same required semantics, proven by one shared conformance suite. |

### What it keeps and what it opens

- **Keeps**: Ecore metamodels and their versions, the reflective API, generated typed code, model-driven tooling, existing Eclipse and Java EMF investments, and the Bindery family (Bindery, Vellum, Tessera, Cambium).
- **Opens**: browser applications; mobile applications, first through JavaScript shells such as React Native and Capacitor running the TypeScript runtime, later through native implementations; offline-first applications that keep a local copy and replay their changes; and Node.js services that do not need a JVM.

### Principles

1. **Ecore is the contract.** No implementation adds metamodel features the others cannot represent.
2. **The protocol is neutral.** It is JSON, defined by a schema and prose, not by how Java serializes its classes. Java EMF's change model maps to it; it does not define it.
3. **Compatibility is tested, not claimed.** An implementation is Sapwood-compatible at a level when it passes that level's conformance scenarios.
4. **Java EMF stays the reference.** The Java implementation wraps EMF instead of replacing it, so existing applications join without rewrites.
5. **Shared semantics, not shared code.** Each implementation is idiomatic in its own language; the conformance suite, not a common codebase, keeps them aligned.

### Conformance levels

| Level | An implementation can | Target |
| --- | --- | --- |
| 1 · Model | Load metamodels, create and edit models with EMF semantics, read and write emfjson and XMI, send notifications | TypeScript runtime, version 1 |
| 2 · Changes | Record, apply and reverse changes in the Sapwood Protocol format | TypeScript runtime and Java adapter, version 1 |
| 3 · Sync | Take part in protocol sessions: open, change, rebase, offline replay, metamodel handshake | TypeScript sync add-on and Java reference server, version 1 |

### Document set

| Document | Covers | Status |
| --- | --- | --- |
| Sapwood architecture and TypeScript runtime (this document) | Vision, TypeScript implementation | Draft |
| Sapwood Protocol | Change format, session messages, metamodel handshake | To be split out of the Java reference server section |
| Sapwood for Java | Protocol adapter over Java EMF, reference server, Cambium integration | To write |
| Conformance suite | Scenario format, levels, recorded traces | To be split out of the Conformance testing section |

## Purpose and scope

This specification defines a clean-room TypeScript implementation of Ecore: a reusable library that browser and Node.js projects depend on to load metamodels, create and edit models, and exchange them with Java EMF without loss.

The runtime is the product. A Java EMF reference server exists in this project only to test it: it records expected behavior, confirms that models and changes produced in TypeScript load correctly in Java EMF, and exercises the runtime end to end over a network. Editors and production servers belong to the projects that reuse the runtime.

Status: working draft. The project is named Sapwood. Its wider aim is to make EMF a cross-platform modeling architecture: Ecore defines the model, a portable protocol defines changes, and Java and TypeScript provide interoperable implementations. This document specifies the TypeScript implementation and calls it "the runtime."

Clean room: the runtime is written from the Ecore metamodel, Java EMF's published API documentation and behavior observed through the conformance suite. No source code is ported or translated from Java EMF, ecore.js, ecore-ts, soft.ts or CrossEcore.

**Terms used here**

- **Java EMF**: Eclipse Modeling Framework 2.x on the JVM, the reference implementation.
- **Runtime**: the TypeScript library this document specifies, split into a core and optional add-on packages. It runs in browsers, Node.js and web workers.
- **Server**: the Java EMF test component in this project ("reference server"). It is test infrastructure, not a product.
- **Conformance**: identical observable behavior on a scenario run by both runtimes, judged by the suite in the Conformance testing section.

## Goals and non-goals

The runtime succeeds when other projects can adopt it as a plain dependency and every in-scope conformance scenario gives the same result in TypeScript as in Java EMF.

**Goals**

1. Reflective Ecore in TypeScript: load any `.ecore` at runtime and create dynamic instances, with no code generation required.
2. EMF-equivalent core semantics: containment, opposite references, multiplicity, uniqueness, unsettable features, defaults, derived features and proxies behave as in Java EMF.
3. Typed notifications with old value, new value, position and event type, plus adapters and change recording.
4. Lossless round-tripping of XMI 2.x and emfjson with Java EMF, including `xmi:id`, `href` and data type literals.
5. Optional generated TypeScript classes built on the reflective core, as Java EMF's generated code sits on `EObjectImpl`.
6. Commands, an editing domain and undo/redo compatible with Java EMF's change model.
7. A small, stable, framework-neutral public API with no runtime dependencies in the core. It runs in browsers, Node.js, web workers and JavaScript mobile shells (React Native, Capacitor).
8. Optional add-ons (sync client, browser storage, UI bindings) that depend on the core, never the reverse.
9. A conformance suite whose expected results come from Java EMF, run both from recorded traces and live against the reference server.

**Non-goals for version 1**

- A production server or multi-user collaboration product. The reference server is test infrastructure; projects that need a server build their own on the runtime's sync add-on.
- Editors. Diagram, form and text editors belong to consuming projects; the runtime exposes the APIs they need.
- OCL evaluation in TypeScript (validation constraints are written in TypeScript).
- EMF.Edit item providers and property sheets.
- Genmodel features beyond generating typed classes (no editor or test generation).
- Binary resource format and XSD-derived (`ExtendedMetaData`) models.

## Architecture overview

The runtime is a set of TypeScript packages: a core that other projects reuse, plus optional add-ons. A Java EMF reference server sits beside it only to test it; both sides share metamodels, formats and the conformance suite.

![Runtime architecture: TypeScript runtime packages beside the Java reference server](images/architecture.png)

Consuming projects depend on the core and editing domain, and pick add-ons as needed. In tests, edits flow down the stack as commands, become change descriptions and travel to the reference server, which applies them with Java EMF and checks the result. The core runtime (highlighted) carries the EMF semantics both sides must agree on.

## Core runtime

The core is a reflective Ecore implementation in which the Ecore metamodel is an instance of itself, as in Java EMF. Every other layer (serialization, commands, sync, generated classes) uses only the core's public reflective API.

### Metamodel bootstrap

- The Ecore package (`EPackage`, `EClass`, `EAttribute`, `EReference`, `EDataType`, `EEnum`, `EEnumLiteral`, `EOperation`, `EParameter`, `EAnnotation`, `EGenericType`, `ETypeParameter`, `EFactory`) is built at module load and frozen. Its nsURI is `http://www.eclipse.org/emf/2002/Ecore`.
- `EClass.eClass() === EClass` holds, and the bootstrap is verified by loading Java EMF's `Ecore.ecore` and comparing it with the built-in package. The two are equal apart from the differences Java EMF itself has between the file and its built-in package: the file's GenModel annotations and the order of its classifiers. Until the `xmi` package exists, the file is read as the emfjson document emfjson-jackson writes for it, which also loses the order of annotation details.
- A package registry maps nsURI to `EPackage`. Packages load from `.ecore` (XMI or emfjson) at runtime or register from generated code.
- After registration a package is frozen: its classes compute feature IDs, `eAllStructuralFeatures`, `eAllSuperTypes` and operation lookup tables once. Editing a metamodel means editing an unfrozen copy and registering a new version.

### Feature identity

- Each structural feature has a stable integer ID within its class, assigned in `eAllStructuralFeatures` order exactly as Java EMF does. Generated classes and the change protocol use these IDs.
- Reflective calls accept an `EStructuralFeature` object or a feature name; names resolve through a precomputed map, never a linear search.
- Instances store values in a slot array indexed by feature ID, not in a name-keyed object. Behavior (computed derived features, operations) lives on the class, never in instance slots. A derived feature the class does not compute is stored in its slot and read, set and notified like any other feature, as on Java EMF's dynamic objects; `derived` and `volatile` alone do not change how a feature behaves.

### EObject contract

`eGet`, `eSet`, `eIsSet`, `eUnset`, `eClass`, `eContainer`, `eContainingFeature`, `eContainmentFeature`, `eContents`, `eAllContents`, `eCrossReferences`, `eResource`, `eIsProxy`, `eProxyURI`, `eInvoke` and `eAdapters` follow Java EMF's `EObject` and `InternalEObject` semantics. Differences are listed in the conformance suite as deliberate deviations, each with a reason.

### Containment and opposites

These rules are where the ecore.js prototype failed; they are normative.

1. An object has at most one container. Adding it to a containment feature removes it from its previous container first, and both removals and additions notify. Resource contents follow Java EMF: through a containment with `resolveProxies=true` (Ecore's default) an object can be contained and the root of its own resource at once, which is cross-resource containment, so neither place removes it from the other. Through a containment with `resolveProxies=false`, gaining a container removes the object from its resource's contents, and adding it to a resource's contents removes it from its container.
2. Setting one end of a reference with an `eOpposite` updates the other end in the same operation, including removing the object from the old opposite's list.
3. A containment cycle (an object containing one of its ancestors) is rejected with an error and changes nothing.
4. Removing an object from a containment feature clears its container and containing feature. It stays reachable by direct reference but belongs to no resource, unless it is itself a root of a resource (cross-resource containment), which it remains.
5. `unsettable` features distinguish "unset" from "set to the default"; `eIsSet` follows Java EMF's rules for each case.

### Lists

- Multi-valued features, attributes and references alike, return an `EList` that notifies on every change. Plain arrays are never exposed for live features.
- `EList` enforces `unique` (adding a duplicate is ignored, as in Java EMF's unique lists) and supports `add`, `addAt`, `set`, `remove`, `removeAt`, `move`, `clear`, `addAll` and `removeAll`, each with one notification or one `ADD_MANY`/`REMOVE_MANY` batch.
- Index errors throw. `size` is always derived from the backing store.
- Lists are iterable, so `for...of` and spread work; read-only array views are available for UI code.

### Feature maps

- A feature map is a many-valued attribute whose type's instance class is `org.eclipse.emf.ecore.util.FeatureMap$Entry`. Its value is a `FeatureMap`: an `EList` of entries, each a feature and one value of that feature, kept in one order.
- A feature belongs to a map when its extended metadata annotation names the map (`group="#name"`). Such a member has no storage of its own. A many-valued member is a live list of its values in the map; a single-valued member reads and writes its one entry, and setting it to null removes the entry.
- A change made through a member or through the map notifies on both features, one notification each, in Java EMF's order as recorded by the feature map scenarios: the member first, then the map, except a move, which the map reports first, and a change that comes from the other end of a reference, which reaches the map first.
- A member that is a reference with an opposite, or a containment, keeps the other end in step. As in Java EMF, a change from the other end of a single-valued member that already has a value adds a second entry; the member still reads the first.
- `eContents` and `eCrossReferences` list a map's values in the map's order, at the map feature's place. Fragments address an object through its member.
- XMI writes each entry as an element named after its feature, in the map's order; a non-containment reference in a map is always an `href`. emfjson has no form for a feature map: saving one that has entries is refused.
- A class of kind `mixed` keeps its element features in its `:mixed` map, which also takes text, comments and CDATA sections as entries of three features of their own (`MixedContent`). XMI writes them between the elements. As on Java EMF with default options, the XMI reader keeps the elements and drops the text between them.
- Covered so far: maps whose members are declared features of the class. Wildcard maps stay empty: with default options Java EMF does not fill them either, and reads what a class does not declare as features that are not found (`xmi/load-wildcards`). Java EMF's extended metadata load and save mode, the only one in which it reads mixed text, is out of scope: Sapwood reads and writes mixed content as Java EMF does with default options.
- A member's list returns the value it replaced, not a feature map entry (deviation D9).

## Notifications, adapters and change recording

Every change to a feature produces one typed `Notification`. A single call can change more than one feature (both ends of an opposite, an old and a new container, `eType` together with `eGenericType`); each of those changes produces its own notification, in the order Java EMF sends them. Every higher layer (undo, sync, UI bindings, derived-feature caches) is built on that one stream.

### Notification

| Field | Meaning |
| --- | --- |
| `eventType` | `SET`, `UNSET`, `ADD`, `REMOVE`, `ADD_MANY`, `REMOVE_MANY`, `MOVE`, `REMOVING_ADAPTER`, `RESOLVE`, plus resource events (`LOADED`, `UNLOADED`, `IS_MODIFIED`) |
| `notifier` | The object or resource that changed |
| `feature` and `featureID` | The structural feature, both as object and as integer |
| `oldValue`, `newValue` | Values before and after; arrays for the `_MANY` events |
| `position` | List index, or the old index for `MOVE`; `NO_INDEX` for single-valued features |
| `wasSet` | Whether the feature was set before the change, for unsettable features |
| `isTouch` | True when the value did not actually change |

Opposite and containment updates produce their own notifications on the other objects, in Java EMF's order. The conformance suite records and compares that order.

### Adapters

- `eAdapters()` returns a list of objects implementing `notifyChanged(n)`. Adapters run synchronously, in insertion order, after the state has changed.
- `eDeliver` can be switched off per object for bulk loads; loaders switch it off and send one `LOADED` resource event.
- `EContentAdapter` (an adapter that attaches itself to an object's whole containment tree) is provided because the change recorder, the sync client and UI bindings all need it.

### Change recording

- A `ChangeRecorder` attached to a resource set records notifications into a `ChangeDescription` that can be applied, reversed or serialized.
- The serialized form is the unit of synchronization (see Java reference server) and of undo. It uses the Sapwood Protocol's change format, which maps one-to-one to Java EMF's change model (`http://www.eclipse.org/emf/2003/Change`), so the server can apply it with `ChangeDescription.apply()`.
- Changes are batched into transactions: everything between `beginTransaction()` and `commit()` becomes one change description and one undo step.

## Resources, URIs, identity and proxies

Resources and resource sets follow Java EMF, with one deliberate change: all input and output is asynchronous, so proxy resolution splits into an explicit async step and a synchronous accessor.

### Resources and resource sets

- `Resource` holds root objects in `contents`, tracks `isModified`, and offers `load(options)` and `save(options)` returning promises.
- `ResourceSet` holds resources, a package registry (falling back to the global one), a resource format registry keyed by content type and file extension (falling back to a default one that holds emfjson for `application/json` and `json`), and a `URIConverter`. A format is looked up by the content type the storage reports, then by the URI's file extension, then by the `*` entry.
- A `ResourceFormat` turns stored bytes into a resource's contents and back, and does no input or output itself. One `Resource` class serves every format; this replaces Java EMF's resource factories, which create a resource subclass per format.
- A `URIHandler` interface abstracts storage: asynchronous `read`, `write`, `exists` and `delete` over bytes. `read` returns the bytes with the content type the storage reports, when it reports one, and `write` is given the format's content type. A handler whose storage can list a folder also offers `list`: the URIs of the files directly in it, sorted (ADR 0064). The in-memory, Origin Private File System and IndexedDB handlers do; the `http(s)` handler cannot. The `URIConverter` holds the handlers a resource set tries, in order. Version 1 ships handlers for `http(s)`, the browser's Origin Private File System, IndexedDB and in-memory (the in-memory handler in the core, the others in `@emf-sapwood/storage`, ADR 0050); Bindery engines plug in through the same interface.

### URIs and fragments

- `URI` implements EMF's URI rules (scheme, authority, segments, query, fragment, resolve, deresolve) and is checked against Java EMF's `URI` through the conformance suite: scenarios record what Java EMF's `URI` answers, and the class is implemented to those traces.
- Object fragments use the resource's ID when it has one (`xmi:id`, or an `iD` attribute), otherwise EMF's path form (`//@classes.2/@features.0`). The same object gets the same fragment on both runtimes.
- Every resource used for synchronization or offline editing must carry IDs. Path fragments change when a list is reordered, so they are unsafe identities once two parties edit concurrently.

### Proxies

- A reference into a resource that is not loaded is held as a proxy: an object of the target class with `eProxyURI` set and no other state.
- `eGet(ref)` returns the proxy without blocking, matching Java EMF's `resolve=false` behavior. It never triggers input or output.
- Resolution is asynchronous and explicit, through the resource set. `await resolve(proxy)` loads the target resource and returns the target, or the proxy itself when the target cannot be found. It replaces nothing, because a proxy does not know which objects refer to it.
- `await resolveFeature(object, feature)` resolves the proxies that one reference of one object holds, and `await resolveAll(scope)` does so for a resource, an object and its contents, or the whole resource set. Both replace the proxies in place and send `RESOLVE` notifications. All needed resources load first; the replacements then happen in one synchronous pass.
- A proxy held in a containment reference resolves the same way. Its target becomes contained by the holder and stays a root of its own resource; a target that already has a container keeps it.
- A reference that cannot be resolved stays a proxy. It is never silently dropped, and saving writes the original `href` back unchanged. As in Java EMF, the resource that holds the reference reports nothing: a proxy that is still a proxy after resolution is the sign, and when the target's document could not be loaded, the target resource's `errors` say why.
- A feature's type is the exception, as in Java EMF: where the runtime needs it (a default value, an unset value, a set, a save), a type proxy whose target can be found without loading, in the resource set or a registered package, is resolved in place with a `RESOLVE` notification (`proxies/registered-package-types`, ADR 0037). Reading `eType` with `eGet` never resolves.
- `resolveProxies=false` references keep Java EMF's meaning: they are never resolved, not by `resolveFeature` and not by `resolveAll` (pinned by the `proxies/resolve-proxies-false` scenario).

## Data types and serialization

The runtime reads and writes XMI 2.x and emfjson so that Java EMF loads its output unchanged, and every attribute value passes through an `EFactory` string conversion that matches Java EMF.

### Data type conversion

- Each `EPackage` has an `EFactory` with `createFromString(dataType, literal)` and `convertToString(dataType, value)`. No layer stores a raw string in a typed attribute.
- Built-in mappings: `EString` → string; `EBoolean` → boolean; `EInt`, `EShort`, `EByte`, `EFloat`, `EDouble` → number; `ELong` and `EBigInteger` → bigint; `EBigDecimal` → `Decimal`, a minimal immutable value built into the core (an unscaled `bigint` and a scale, no arithmetic) whose literals match Java's `BigDecimal.toString()`; `EDate` → `Date` using EMF's date literal format; `EChar` → one-character string; `EByteArray` → `Uint8Array`; enums → frozen `EEnumLiteral` instances.
- Literal formats are tested against Java EMF on edge values: `NaN`, infinities, `-0`, long and short limits, dates near time-zone boundaries.
- Dates are written and read in UTC unless a `timeZone` option names another zone: a fixed offset or an IANA name. Java EMF uses the zone of the machine it runs on; with that zone, Sapwood writes the same literals, daylight saving and historical offsets included (ADR 0028).
- Custom data types register conversion functions; generated code emits them from the genmodel's instance type names. An app that only carries such values can opt a package in to keeping them as their literal text (ADR 0059); without a conversion, a value is refused (deviation D7).

### XMI

- Reading uses a streaming SAX-style parser with DTD and external entity processing disabled. Writing produces XMI that Java EMF's `XMIResourceImpl` loads with default options.
- Supported: `xmi:id`, `xsi:type`, `href` cross-document references, multiple roots, namespace prefixes from the package, attribute-versus-element choices for many-valued attributes, and `eAnnotations` with details maps.
- `xmi:Extension` elements inside an object are kept for that object, per resource, and written again after its features, as Java EMF writes them (ADR 0026).
- Save options mirror the common Java ones: `USE_ENCODED_ATTRIBUTE_STYLE`, `SCHEMA_LOCATION`, `KEEP_DEFAULT_CONTENT`, line width, line delimiter and encoding. The line delimiter defaults to `\n`; Java EMF's default is the platform's, so a file written on Windows comes back byte for byte when saved with `\r\n`.
- Round-trip rule: load then save of a file Java EMF wrote must reproduce Java EMF's output byte-for-byte with matching options. Whitespace and attribute-order differences fail the test.

### emfjson

- The JSON format is the one written by emfjson-jackson (Eclipse EMF Cloud's maintained release), including `eClass`, `$ref`, `@id` and type information options.
- emfjson is the default format for the sync channel and local persistence. XMI is for interchange with files and Eclipse tools.

## Generated TypeScript API

A generator turns `.ecore` (and optionally `.genmodel`) into typed TypeScript classes that subclass the reflective core, so generated and dynamic objects interoperate in the same resource and the same change stream.

- **Input**: `.ecore`, or a `.genmodel` and the `.ecore` files it names, whose package prefixes, copyright text and feature properties (`Editable`, `Readonly`, `None`) shape the generated API (ADR 0043). Data types' instance types come from the `.ecore`. The generator runs on Node.js as a CLI and a build-tool plugin, so Java and Eclipse are not required.
- **Output per package**: a package module (metamodel built from embedded emfjson at load), a factory, one interface and one class per `EClass`, enums as frozen literal objects, and a `.d.ts`-clean public surface.
- **Accessors**: typed getters and setters (`library.name`, `library.books`) that delegate to the slot array by feature ID. They produce the same notifications as `eSet` and `eGet`.
- **Multiple inheritance**: Ecore allows several supertypes and TypeScript allows one base class. The first supertype is the base class; the others contribute interfaces and mixin accessors, as Java EMF does with its "first supertype extends" rule.
- **Operations and derived features**: generated as stub methods for hand-written bodies. Bodies live in separate files the generator never overwrites, replacing Java EMF's `@generated NOT` markers.
- **Type safety**: `eGet` and `eSet` have typed overloads per generated class, so `book.eGet(LibraryPackage.BOOK__TITLE)` returns `string`.
- **Tree-shaking**: each package is its own ES module with no side effects beyond registry registration on import.

## Editing domain, commands and undo

All user edits go through an editing domain that runs commands as transactions, so each user action is one undo step, one change description and one sync message.

- **Commands**: `SetCommand`, `AddCommand`, `RemoveCommand`, `MoveCommand`, `ReplaceCommand`, `DeleteCommand` (removes an object and clears every reference to it in the resource set) and `CompoundCommand`, with `canExecute`, `execute`, `undo` and `redo`.
- **Recording, not hand-written undo**: each command runs inside a change recorder, and undo applies the reversed change description. Custom commands therefore get correct undo without writing it.
- **Command stack**: linear undo and redo, a save point for `isModified`, and listeners for UI state. One stack per editing domain.
- **Read-only rules**: resources can be marked read-only (for example, a metamodel or a library loaded from the server). Commands that touch them fail `canExecute`.
- **Model Hub fit**: the `modelhub` add-on serves the operations EMF Cloud's Model Hub expects from a model service (get, edit by command, subscribe, validate, undo, redo, save), so the runtime can serve as a Model Hub language contribution. Model Hub keeps the model as JSON with its own command stack, so there the undo, redo and dirty state are Model Hub's, and Sapwood edits by reading the model into a resource (ADR 0055).
- **Validation**: an `EValidator` registry with multiplicity, type, containment and unique-ID checks built in, and TypeScript constraint functions per class. Results are `Diagnostic` trees with severity, message and the objects concerned.

## Java reference server (test infrastructure)

The reference server is a minimal Java EMF process built on Sapwood for Java, the protocol adapter over Java EMF, that lets the conformance suite run end to end, over a real network, against the runtime's sync add-on. It is kept small, is started by the test runner, and is not hardened for production. Its protocol also serves as the reference design for projects that build their own servers.

**What it tests**

- Interchange over the wire: models saved by the runtime load in Java EMF, and the reverse.
- Change model compatibility: change descriptions recorded in TypeScript apply in Java with `ChangeDescription.apply()` and produce the same model.
- Sync add-on behavior: ordering, rejection and rebase under scripted concurrent test clients.
- Live oracle: any scenario can run against Java EMF on demand, so new scenarios get expected results without a separate recording step.

### Server component

- A small Java application that wraps a `ResourceSet` per test workspace and applies incoming change descriptions with Java EMF's change model. It also hosts the Java side of the conformance harness and runs Cambium to upgrade older documents (see Metamodel versions and migration).
- Storage is in memory or plain XMI files by default. A Bindery engine can be plugged in to test the runtime against EMFStore or CDO.
- Each resource carries a monotonically increasing version number.

### Protocol

Transport is a WebSocket carrying JSON messages, with an HTTP fallback for load and save (`GET /resource`, `POST /change`; ADR 0035). Messages:

| Message | Direction | Content |
| --- | --- | --- |
| `open` | client → server | resource URI, last known version (or none), metamodel nsURI and hash |
| `snapshot` | server → client | resource in emfjson, current version |
| `delta` | server → client | changes since the client's version, when the server still has them, each with the transaction ID its client gave it |
| `upgrade-required` | server → client | resource URI, the document's newer metamodel nsURI |
| `upgrade` | client → server | resource URI, the document (or none, for the one the server holds), target nsURI (default: newest) |
| `upgraded` | server → client | upgraded document and its nsURI, new version if the server holds it, Cambium migration report (steps and problems) |
| `change` | client → server | client transaction ID, base version, change description in emfjson |
| `ack` | server → client | transaction ID, new version |
| `reject` | server → client | transaction ID, reason (conflict, validation, permission), diagnostics |
| `remote` | server → client | version, change description, author |
| `close` | either | resource URI |
| `error` | server → client | why a message could not be handled, and the resource URI when it is about one |

Documents and change descriptions in these messages write dates in UTC, whatever zone either side runs in (ADR 0034).

### Editing sequence

1. The client runs a command locally; the UI updates at once, and the change description joins a pending queue.
2. The client sends `change` with the version it started from.
3. If the base version is current, the server applies the change, increments the version and replies `ack`. It sends `remote` to every other subscriber.
4. If the base is stale, the server checks whether the change touches any object and feature changed since that base. If not, it applies the change as in step 3.
5. If it does, the server replies `reject` with reason `conflict`.
6. On `remote` or `reject`, the client undoes its pending changes, applies the server's changes and re-executes its pending commands (commands, not recorded deltas), then resends. A command that no longer passes `canExecute` is dropped and reported to the user.
7. Offline, commands still run and queue. On reconnect the client opens each resource again from the last version the server confirmed and rebases its queue on the `delta`, finding a change of its own that the server applied before the connection was lost by its transaction ID (ADR 0045).

### Identity rules

Objects in synchronized resources must have IDs (UUIDs by default, generated on creation). Change descriptions refer to objects by resource URI plus ID, never by path fragment.

## Metamodel versions and migration

The runtime detects which metamodel version a document uses and never migrates a model itself. Cambium, running on the server, upgrades older documents, and the runtime loads the result.

### Version identity

- The runtime follows Cambium's identity rule: a root nsURI of the form `http://host/…/packageId/version` names exactly one metamodel version, and that nsURI is the document's content type (Bindery SPI-08).
- Versions are `major.minor.patch`, compared segment by segment as Cambium's `VersionIdentifier` does. Lineage is linear and forward-only; there is no downgrade.
- The package registry holds several versions of a package at once. Each resource set can carry its own registry with the global one as fallback, mirroring Cambium's registry isolation.

### Detecting an older document

- Before a full parse, a resource reads just enough of the stream to find the root nsURI: the XMI root element, or the first `eClass` in emfjson.
- If that version is older than the one the application requires, `load` fails with a typed `VersionMismatch` error carrying both versions. It never half-loads a document.
- With the `readOnlyOlderVersions` option, the runtime instead loads the document against its own metamodel version as a dynamic model, read-only, so an offline client can still view it.

### Detecting a newer document

- An application declares the newest version of a family it works with (`allowUpTo`), as one built on generated classes works only with the version it was generated from. The generated evolution module declares it in one call, `allowUpToNewestVersion`. A newer document is refused with a typed `VersionMismatch` before it is read, as is one newer than every version the application has registered.
- With the `readOnlyNewerVersions` option, a document newer than the version allowed is loaded against its own metamodel version as a dynamic model, read-only, when that version is registered; the application fetches it from the server by nsURI first. The core fetches nothing (ADR 0066).

### Upgrading through Cambium

1. The client sends the document, or its URI if the server holds it, with a target version (default: latest).
2. The server loads it through Cambium's `UpgradingResourceSet`, which runs the migrator chain one version at a time.
3. The server returns the upgraded document in the same format, with a report of the steps taken and any problems the migrators recorded.
4. The client loads the result normally. A server-held document is stored at the new version, and later `open` calls return it.

- **Formats**: the reference server registers an emfjson resource factory beside XMI, so Cambium reads and writes what the runtime sends.
- **Cross-document references** survive: Cambium keeps them as unresolved proxies and writes them back as read, and the runtime preserves `href`s as read. Documents that reference each other are upgraded to the same version before proxies are resolved.
- **Tessera-partitioned models** are upgraded on the server in bulk with Cambium's partitioned migration, not one request per partition.

### Sharing metamodels

- Cambium's model evolution (the versioned `.ecore` files and the `.evolution` model) is the single source of truth. Cambium's build exports a plain evolution manifest (the model versions in order, each with its root package and the dependent packages declared for it, and each package's `.ecore`, nsURI and content hash), and the TypeScript generator reads that manifest, not the `.evolution` model, to build one npm package per model evolution containing:
  - every package of every model version as emfjson, so older versions can be detected and viewed;
  - the model versions in order, with their packages' nsURIs and a content hash per package;
  - generated TypeScript classes for the newest model version only, its root package and its dependent packages, matching Cambium's policy of generated code for the newest version and dynamic packages for older ones.
- Published versions never change. A metamodel change means a new version, a new nsURI and a new Cambium migrator.
- The manifest's format is in ADR 0042, agreed with Cambium, whose `emodel:write-manifest` goal writes it on every build of a model project.
- The server also serves metamodels at runtime, by nsURI (metamodel and hash) and by model evolution (the evolution manifest), backed by Cambium's evolution registry. Generic tools working with dynamic models fetch them on demand and cache them.
- Applications built on generated classes cannot adopt a new version at runtime; they need a release with the new npm package. Until then they open newer documents read-only or not at all (see Detecting a newer document).

### Version handshake when syncing

- `open` carries the client's nsURI and metamodel hash. If the server's document is newer, it replies `upgrade-required` with the target version; the client fetches that metamodel and the upgraded snapshot. If the client's is newer, the server answers with an error: a client upgrades the server's document with `upgrade`, never as a side effect of `open`.
- When the server upgrades a document it holds, every other client with it open gets `upgrade-required` and has to open it again (ADR 0036).
- A different hash for the same nsURI is an error: one side holds an unpublished or altered metamodel. The hash is `sha256:` and the SHA-256 of the metamodel's canonical form, the same in both runtimes and independent of file formatting and location (ADR 0038).
- Pending offline changes recorded against the old version are not migrated. After the upgrade, the client re-executes its pending commands against the new version by feature name, and reports those that no longer apply, as in a rebase.

## Browser persistence, Bindery and Tessera

Bindery's document model (New, Open, Save, Save As, Close over pluggable engines) lives in Bindery, on top of the core (ADR 0034); the optional storage add-on ships the storage handlers its browser engines use and reads Tessera's partitions, so the same model can live on a server, in browser storage or in a file without the application changing.

### Local persistence

- Open resources are cached in IndexedDB as emfjson with their server version. A reload reopens them without a network round trip, then asks the server for a `delta`.
- The pending change queue is persisted too, so offline edits survive a closed tab. On reconnect the queue replays through the normal editing sequence.
- Files the user opens or saves locally use the File System Access API where the browser supports it, and download/upload elsewhere. `LocalFileHandler` in the storage add-on serves them as `local:` URIs (ADR 0057).

### Bindery engines in the browser

| Bindery engine | Browser counterpart |
| --- | --- |
| Filesystem XMI | Bindery's XMI engine: XMI read and written by `@emf-sapwood/xmi`, stored in the Origin Private File System, in files the user picks, in memory, or over http(s) |
| Vellum (offline, sharable) | Bindery's Vellum engine: a Vellum workspace in the browser through Vellum's Sapwood binding, `@vellum/sapwood`, not Sapwood's sync add-on (ADR 0049) |
| EMFStore (offline, sharable) | None in 1.0 |
| CDO (online, sharable) | None in 1.0 |

The browser exposes Bindery's operations through a TypeScript interface with the same names, so applications written against Bindery move between desktop and browser with little change. The split follows Bindery's browser specification (ADR 0060). Bindery serves files the user picks with its own handler; `LocalFileHandler` (ADR 0057) can serve them as `local:` URIs, if Bindery chooses to move to it.

### Partitioning

- Large models are split into several resources using Tessera's partitioning rules, so the browser loads only the partitions an editor needs.
- Cross-partition references are proxies resolved on demand (see Proxies). Tessera names each partition's file after its root's ID and rewrites references to an object that moves, so the `href`s in the files tell the runtime which resource to fetch; the sidecars are Tessera's own.
- Version 1 reads Tessera stores and does not write them: edits are saved by Tessera on the server. A save Tessera committed but did not finish is read through its journal (ADR 0056).
- Target for version 1, confirmed by a benchmark run in CI: open a 1-million-object model by loading under 5% of it for a typical editor view (ADR 0056).

## UI framework integration

UI integration ships as optional add-ons: the model stays mutable, as EMF requires, and UI frameworks see it through a thin reactive layer driven by notifications, so no editor copies the model into its own state.

- **Reactive bindings**: a package that turns notifications into fine-grained signals (one per object and feature). Bindings exist for React (`useEObject`, `useFeature`, `useEList`, built on `useSyncExternalStore`) and for any signals library through a small adapter.
- **Snapshots on demand**: an immutable, structurally shared snapshot of a subtree is available for frameworks or tools that need one. It is derived from the live model, never the other way round.
- **Batching**: notifications within a transaction are delivered to the UI once, at commit, to avoid re-rendering per change.
- **EMF.cloud Model Hub**: an adapter registers the runtime as a Model Hub model service, so Theia and VS Code extensions built on Model Hub use it without changes.
- **Diagrams (GLSP)**: GLSP's graphical model is built from the runtime through a mapping layer; edits from the diagram run as commands on the editing domain. This is after 1.0.
- **Forms (JSON Forms)**: a generator derives JSON Schema and UI Schema from an `EClass`, so JSON Forms renders property editors. Writes go through commands. `@emf-sapwood/jsonforms` ships it in 1.0 (ADR 0061).
- **Text (Langium)**: a bridge maps between a Langium AST and runtime objects for DSLs that need a textual view. This is a later phase.

## Conformance testing

Java EMF is the oracle: each scenario is written once in a neutral format, run on Java EMF to record the expected result, then run on the browser runtime and compared. A release ships only when every in-scope scenario passes.

### How it works

1. A scenario is a JSON script: metamodel, starting model and a list of operations (`set`, `add`, `move`, `delete`, `load`, `save`, `resolve`, `applyChange`).
2. A Java harness runs the script on Java EMF and records the trace: final model as emfjson and XMI, the full notification sequence, the change description and any exceptions.
3. A TypeScript harness runs the same script and produces the same trace format.
4. A comparator reports differences. A known, accepted difference is recorded as a deviation with its reason and the scenario stays green.

Recorded traces let the TypeScript suite run in CI without a JVM. The reference server runs the same scenarios live when traces need refreshing or a new scenario is added.

### Scenario families

| Family | Examples |
| --- | --- |
| Bootstrap | `Ecore.ecore` loads and equals the built-in package, apart from its GenModel annotations and classifier order; feature IDs match Java |
| Containment | Move between containers; move between resources; cycle rejected; remove clears container |
| Opposites | Set one end, single and many; replace an end; opposite plus containment |
| Lists | Duplicates in unique lists; move; out-of-range index; `ADD_MANY` and `REMOVE_MANY` |
| Feature maps | Change through a member and through the map; single-valued members; batch and clear; contents order; text, comments and CDATA in mixed content |
| Unsettable and defaults | `eIsSet` before and after set-to-default and unset |
| Notifications | Event order across opposite and containment updates; touch events |
| Data types | Edge literals for every built-in type; enums; custom types |
| XMI and emfjson | Byte-for-byte round trip of Java-written files; multiple roots; `href`; annotations |
| Proxies | Unloaded reference; resolve on demand; unresolvable reference survives save |
| Change model | Record, reverse, apply on the other runtime, compare |
| Versions and migration | Version detected from nsURI; older or newer document refused or opened read-only; Cambium upgrade round trip keeps IDs and `href`s; hash mismatch rejected |
| Sync | Concurrent non-overlapping edits merge; overlapping edits reject and rebase; pending changes replayed after an upgrade |

Sources for scenarios: Java EMF's own JUnit tests, the defects found in the ecore.js review, and bugs found in use.

## Packaging, performance, security and licensing

The runtime ships as small, dependency-free ES modules under EPL-2.0, with performance budgets enforced in CI.

### Packages

| Package | Contents | Runs on |
| --- | --- | --- |
| `core` | Ecore bootstrap, EObject, EList, notifications, resources, URIs, emfjson | Browser, Node.js, workers |
| `xmi` | XMI reader and writer | Browser, Node.js |
| `change` | Change recorder, change model, transactions | Browser, Node.js |
| `edit` | Editing domain, commands, command stack | Browser, Node.js |
| `validation` | Validation: built-in checks, constraints, `Diagnostic` trees | Browser, Node.js, workers |
| `storage` | Storage handlers for `http(s)`, the Origin Private File System, IndexedDB and local files (File System Access), and reading Tessera stores; Bindery's document model stays in Bindery (ADR 0060) | Browser, Node.js |
| `sync` | Sync client, local cache, pending queue | Browser |
| `react`, `signals` | UI bindings | Browser |
| `jsonforms` | JSON Schema, UI schema and form data for JSON Forms; form changes applied as commands | Browser |
| `codegen` | Generator CLI and build plugins | Node.js |
| `modelhub` | EMF.cloud Model Hub adapter | Node.js, Theia |
| `server` (Java) | Reference server and conformance harness (test only, not published) | JVM |

TypeScript in strict mode, ES2022 target, ESM only. The public API follows semantic versioning from 1.0; anything not exported from a package's index, or tagged `@internal`, is internal, and each package's API is kept in a report that CI checks (ADR 0058). `core` has no runtime dependencies.

### Performance budgets

Measured in ADR 0062.

- `core` under 40 KB minified and gzipped. Confirmed: 36.1 KB, checked in CI.
- Feature access by ID in constant time; by name through a precomputed map.
- Loading emfjson within 2× the time of `JSON.parse` plus object creation for the same document. Met: 1.3 to 2.1×, under 2× in most runs, with direct loading (ADR 0063; `scripts/bench/emfjson-load.mjs`). Generated classes, Ecore metaobjects and classes with feature maps load through `eSet` and `add`, at about twice that.
- Loading can run in a Web Worker and transfer the result, so large loads never block the UI thread.

### Security

- XMI parsing disables DTDs and external entities and caps entity expansion and nesting depth.
- Models are treated as untrusted input: no `eval`, no dynamic code from model content, and operation bodies only from generated code.
- The sync server checks permission per resource on every message; it never trusts the client's base version or object IDs without validation.

### Licensing and governance

- EPL-2.0, matching EMF and EMF Cloud, so code and ideas can move between them.
- Clean room: no code is ported or translated from Java EMF, ecore.js, ecore-ts, soft.ts or CrossEcore. The reading rules for implementers are in `docs/decisions/0001-clean-room-implementation.md`.
- Open: an independent project now, with a later proposal to EMF Cloud once the conformance suite shows parity (see Open questions).

## Roadmap

Work runs in five phases, and each phase ends at a gate defined by conformance scenarios rather than by date. The spike comes first to prove the clean-room core design and the trace-recording harness before most of the core is written.

![Roadmap: five phases, each closed by a conformance gate](images/roadmap.png)

Durations are not yet estimated; they follow from the spike's findings.

## Open questions

The first two decisions shape phase 1 and should be settled before work starts.

- [x] **Clean-room rules**: which sources implementers may read (the Ecore metamodel, Java EMF Javadoc, the EMF book, test traces) and which they may not (Java EMF source, other TypeScript implementations). Settled in `docs/decisions/0001-clean-room-implementation.md`.
- [x] **First consuming project**: decided (December 2026). Bindery adopts the runtime first, on the core, XMI, emfjson and generated classes. Vellum uses the core and syncs through Vellum, not through the sync add-on, which has no first adopter yet (ADR 0049).
- [ ] **Protocol split**: when to move the Sapwood Protocol into its own specification, and whether its schema is versioned separately from the implementations.
- [ ] **Next platform**: after TypeScript, is the third implementation Swift, Kotlin, or Kotlin Multiplatform covering both mobile platforms?
- [x] **Newer documents in older apps**: decided (December 2026). Refused by default with a typed `VersionMismatch`; with an opt-in, opened read-only as a dynamic model when the newer metamodel is registered (ADR 0066).
- [x] **Metamodel export**: decided (December 2026). Cambium's build exports a plain evolution manifest (model versions in order, each with its packages' `.ecore`, nsURI and hash), and the TypeScript generator reads it to build one npm package per model evolution. Neither side depends on the other's internal format (see Sharing metamodels).
- [x] **Reference server scope**: decided (December 2026). A minimal standalone server for the conformance suite; EMF.cloud is met by the later Model Hub adapter, not by running the suite against its Java Model Server (ADR 0034).
- [x] **Package boundaries**: decided (December 2026). The editing domain is a separate package, `@emf-sapwood/edit`, as drafted here (ADR 0029, ADR 0034).
- [x] **Validation's package**: decided (December 2026). Validation is a package of its own, `@emf-sapwood/validation`, which depends only on the core (ADR 0047).
- [x] **Bindery interface**: decided (December 2026). It lives in Bindery, on top of `@emf-sapwood/core`; Sapwood ships the storage handlers Bindery's browser engines use (ADR 0034).
- [x] **EMF baseline**: decided (December 2026). The oracle is pinned (Ecore 2.44.0, XMI 2.41.0, Change 2.18.0, Edit 2.25.0, Common 2.47.0); a weekly canary re-records the traces on the newest releases and fails on any behavior change, and a newer behavior becomes the baseline through a pull request that bumps the pins (ADR 0046).
- [x] **Decimal type** for `EBigDecimal`: a minimal built-in `Decimal` in the core (ADR 0014).
- [ ] **OCL**: leave out, or evaluate a TypeScript OCL engine as a later add-on?
- [ ] **Governance**: when, if ever, to propose Sapwood to Eclipse EMF Cloud.

## Sources

- [ecore.js](https://github.com/emfjson/ecore.js): design reference; source reviewed December 2026
- [EMF Cloud overview and Model Hub](https://eclipse.dev/emfcloud/documentation/overview)
- [EMF Cloud EMF Model Server](https://eclipse.dev/emfcloud/documentation/emf/)
- [ecore-ts](https://github.com/blackbelttechnology/ecore-ts), [soft.ts](https://github.com/masagroup/soft.ts), [CrossEcore](https://github.com/crossecore): candidate TypeScript implementations
- [Cambium](https://github.com/sdybiec/EMF-Model-Evolution) and its [framework specification](https://sdybiec.github.io/EMF-Model-Evolution/): model migration, release 2.1.0 reviewed December 2026
