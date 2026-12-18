# Conformance suite

Java EMF is the oracle. Each scenario is written once in a neutral JSON format, run on Java EMF to record the expected trace, then run on each Sapwood implementation and compared. An implementation is Sapwood-compatible at a level when every in-scope scenario for that level passes.

## Layout

```
scenarios/<family>/<name>.json   scenario scripts
traces/<family>/<name>.json      traces recorded on Java EMF (committed; CI re-records them on Java 21 and fails if any changes)
metamodels/                      .ecore files the scenarios use
end-to-end/<name>.json           scripted sync clients run against the Java reference server (see end-to-end/README.md)
deviations.md                    accepted differences, each with its reason
```

## Levels

| Level | Covers |
| --- | --- |
| 1 · Model | Bootstrap, containment, opposites, lists, unsettable and defaults, notifications, data types, emfjson and XMI, proxies |
| 2 · Changes | Recording, applying and reversing changes in the Sapwood Protocol format |
| 3 · Sync | Protocol sessions: open, change, rebase, offline replay, metamodel handshake |

## Recording traces

The traces are recorded on a pinned Java EMF release, the baseline, set in `java/pom.xml` (ADR 0046). The weekly `EMF canary` workflow runs `java/emf-canary.sh`, which re-records every trace on the newest releases without changing the pins and fails, listing the traces, if any trace changes beyond the `oracle` line that names the release. To move the baseline, bump the pins, re-record, change Sapwood to match, and add a row to ADR 0046's log.

Traces are recorded by the Java harness in `java/sapwood-conformance-harness` and committed, so the TypeScript suite runs without a JVM:

```bash
cd java
mvn -q install
mvn -q -pl sapwood-conformance-harness exec:java
```

This rewrites `traces/**` from `scenarios/**` and writes each `metamodels/**.ecore` as canonical JSON (`.json` beside it) for the TypeScript harness, which has no XMI reader yet. A metamodel that refers to another file, such as `metamodels/cambium/Library/2.4.0/library.ecore` to Cambium's Person, loads that file too, and both harnesses register it as a metamodel of its own. The oracle release is pinned in `java/pom.xml`.

### The live oracle

A scenario can also run on Java EMF as its test runs, without recording it first (ADR 0039). Start the reference server with `--conformance` and its HTTP fallback, then point the TypeScript tests at it:

```bash
cd java
mvn -q install -DskipTests
java -cp "sapwood-reference-server/target/classes:$(cat sapwood-reference-server/target/classpath.txt)" \
  dev.sapwood.server.ReferenceServer --port 0 --http-port 8081 --conformance ../conformance
```

```bash
SAPWOOD_ORACLE=http://localhost:8081 npm test
```

With `SAPWOOD_ORACLE` set, every conformance test gets its trace from `POST /oracle`; without it, from `traces/**`. A new scenario still needs its trace recorded and committed before it is merged, since CI's TypeScript job reads the files. CI's `traces` job also runs the whole suite against the live oracle.

## Scenario format (phase 0)

Decided in [ADR 0002](../docs/decisions/0002-phase-0-scenario-and-trace-format.md). A scenario is a list of steps run against dynamic objects that the scenario creates and names:

```json
{
  "id": "containment/move-between-containers",
  "level": 1,
  "description": "Adding a contained object to another container removes it from the first.",
  "metamodel": "metamodels/library.ecore",
  "steps": [
    { "op": "create", "class": "Shelf", "as": "s1" },
    { "op": "create", "class": "Book", "as": "b1" },
    { "op": "add", "target": "s1", "feature": "books", "value": { "ref": "b1" } }
  ]
}
```

A scenario's metamodel is registered in its resource set with the packages nested in it, each under its own namespace; `"nestedPackages": false` registers the outer package only.

A scenario is recorded in UTC unless it names a Java time zone ID in `"timeZone"`, such as `"Europe/Berlin"` or `"GMT+05:30"`. The recorder runs such scenarios in a JVM of its own started in that zone, since Java EMF and emfjson-jackson write and read dates in the JVM's default zone; the TypeScript runner passes the zone to Sapwood as the `timeZone` option (ADR 0028).

| Op | Fields | Result |
| --- | --- | --- |
| `create` | `class`, `as`, optional `package` (nsURI); or `classObject` (the name of a class read by an earlier step, such as `loadXmi`) and `as` | none |
| `set`, `unset` | `target`, `feature`, `value` (for `set`) | none |
| `get`, `isSet` | `target`, `feature`; `get` takes an optional `index` (one element of a list) and `as` | the value; a boolean. `as` names the object read, if it has no name yet, so later steps can use it and its notifications are recorded |
| `add` | `target`, `feature`, `value`, optional `index` | boolean (only without `index`) |
| `addAll` | `target`, `feature`, `values`, optional `index` | boolean |
| `setAt` | `target`, `feature`, `index`, `value` | the replaced element |
| `remove`, `removeAt` | `target`, `feature`, `value` or `index` | boolean; the removed element |
| `removeAll` | `target`, `feature`, `values` | boolean |
| `move` | `target`, `feature`, `from`, `to` | the moved element |
| `clear` | `target`, `feature` | none |
| `container` | `target` | `{ "container", "feature" }` |
| `contents`, `allContents`, `crossReferences` | `target` | the objects, without resolving proxies |
| `addAdapter`, `addContentAdapter` | `target` or `resource`, `as`, optional `observe` (names), optional `observeIndex` | none. Adds a recording adapter under that name, or the same adapter again if the name is in use; `observe` counts only when the adapter is created. Notifications it receives carry `"adapter": name`, and with `observe` also `"observed"`: for each observed object, what `container` answers for it while that notification is delivered; with `observeIndex: true` as well, each entry adds `"index"`, the object's position in its containing list at that moment (-1 if the list does not hold it yet, null for a single-valued or no container) |
| `removeAdapter` | `target` or `resource`, `adapter` | boolean |
| `adapterTargets` | `adapter` | the named objects, then resources, that have the adapter |
| `setDeliver`, `deliver` | `target` or `resource`, `value` (for `setDeliver`) | none; a boolean |
| `createResource` | `uri`, `as`, optional `uuids` | none. With `"uuids": true` the resource generates an ID for every object that joins it |
| `resourceAdd`, `resourceRemove` | `resource`, `value`, optional `index` (add) | boolean (add only without `index`) |
| `resourceAddAll`, `resourceRemoveAll` | `resource`, `values`, optional `index` (add) | boolean |
| `resourceSetAt`, `resourceRemoveAt`, `resourceMove` | `resource`, and `index` with `value`, `index`, or `to` with `from` | the old or moved root |
| `resourceClear`, `resourceContents` | `resource` | none; the roots |
| `resourceOf`, `fragment` | `target` | `{ "resource": name }` or null; the object's fragment (its ID or its path) or null |
| `objectAt` | `resource`, `fragment` | the object or null. `fragment` is text, or `{ "idOf": name }` for the ID that object has in the resource at that moment |
| `setId`, `idOf` | `resource`, `target`, `id` (for `setId`; null clears it) | none; the ID the resource holds for the object, or null |
| `save` | `resource`, optional `options` | `{ "json": document }`: the resource's contents as emfjson. `options` are emfjson-jackson feature names with booleans: `OPTION_SERIALIZE_TYPE`, `OPTION_SERIALIZE_DEFAULT_VALUE`, `OPTION_USE_ID` |
| `load` | `resource`, `json`, optional `names`, optional `options` | none. Reads the emfjson document into the resource. `options` as for `save`; only `OPTION_USE_ID` matters. `names` maps a name to the fragment of a loaded object, so later steps can use it and its notifications are recorded |
| `createProxy` | `class`, `uri`, `as` | none |
| `isProxy` | `target` | boolean |
| `mixedFeatures` | `target` | the features of text, comments and CDATA in mixed content: for each its entry name, name, bounds and flags, and its feature ID in the target's class |
| `proxyUri` | `target` | the proxy URI as text, or null |
| `resolve` | `target`, `feature` | the feature's value after resolving the proxies it holds |
| `resolveAll` | optional `resource` | none |
| `featureIds` | `class`, optional `package` | feature names in feature ID order |
| `operations` | `class`, optional `package` | `{ "count", "all": [{ "operation", "id", "ownId", "override", "isOverrideOf" }], "byId" }`: each of the class's operations as `Class.name(Type, Type)` with its ID in the class and in its own class, what overrides it and what it overrides; `byId` looks up IDs -1 to `count` |
| `invoke` | `target` (a name, `{ "uri" }` for a metamodel object or `{ "factory": nsURI }`), `operation` (URI), `args`, optional `nullArgs` | what `eInvoke` returns. An error an operation throws is recorded by its own kind |
| `dumpPackage` | `nsURI`, optional `exclude` (feature names) | the package as a canonical tree |
| `metamodelHash` | `nsURI` | the registered package's content hash, `sha256:` and hex, as the Sapwood Protocol's `open` carries it (ADR 0038). Java's comes from Sapwood for Java's `MetamodelHash` |
| `uri` | `value` (the URI text, or the text to escape), `call`, optional `args` | what Java EMF's `URI` answers: a text, a boolean, null, or for `parts` every part and the true questions under `flags` |
| `setModified`, `setTrackingModification` | `resource`, `value` | none |
| `isModified`, `isTrackingModification` | `resource` | boolean |
| `unload` | `resource` | none |
| `convert` | `dataType` (a metamodel URI), `literal` | `{ "value", "literal" }`: the literal read as a value of the data type by `createFromString`, and that value written back by `convertToString`. A value with no neutral form is `"opaque": true` |
| `loadXmi` | `resource`, `xml` (the document's lines) or `file` (a path in this directory, read as bytes), optional `encoding` (the bytes the document is handed over as: `UTF-8` by default, `UTF-16`, `ISO-8859-1`), optional `names` as for `load` | none. Reads the XMI document into the resource; a document that leaves errors fails with `IllegalArgument` after its notifications. Needs `"requires": "xmi"` |
| `saveXmi` with `file` | `resource`, `file`, optional `options` as below | `{ "sameAsFile": boolean }`: whether the saved bytes equal the file's. A resource whose URI ends in `.ecore` is saved as Java EMF's Ecore resource factory saves it, with any `options` on top |
| `diagnostics` | `resource` | `{ "errors": [...], "warnings": [...] }`, each entry `{ "diagnostic": kind }`; a document that could not be read at all is `IO` |
| `saveXmi` | `resource`, optional `options` (Java EMF's XMI option names with boolean, number or text values, such as `ENCODING`, `LINE_WIDTH`, `KEEP_DEFAULT_CONTENT`) | `{ "xml": [line, …] }`: the XMI document the resource is saved as, split at line breaks, so a document that ends with one has `""` as its last line. Generated IDs stand as `"<id:n>"`. Needs `"requires": "xmi"` |
| `setMetamodelUri` | `uri` (null to undo) | none. Says where the scenario's metamodel is stored, for what a saved document says about its location. On Java EMF the metamodel's resource gets this URI in place of the namespace URI; in Sapwood the package becomes a root of a resource with it. The run undoes it at its end, and steps that read metamodel URIs should not follow it |
| `setUri`, `resourceUri` | `resource`, and `uri` to set | sets the resource's URI; `resourceUri` gives it as text |
| `store` | `uri`, optional `xml` (the document's lines), optional `as` | none. Puts a document where the resource set reads from, so that `resolve`, `resolveAll` and `loadStored` can load it; without `xml` nothing is stored. `as` names the resource that resolution creates for this URI, and its notifications are recorded from then on. Only `mem:` URIs are served, and only in a scenario that has a `store` step |
| `loadStored` | `resource`, optional `names` as for `load` | none. Loads the resource from where its URI is stored; nothing stored, or a document that leaves errors, fails with `IllegalArgument` after its notifications |
| `beginRecording` | `as`, optional `resources` or `objects` (names) | none. Starts a change recorder on the resource set, or on what is listed. Needs `"requires": "change"`, as do the next five |
| `summarize` | `recorder` | the change description so far: `{ objectChanges: [{ object, featureChanges: [{ feature, set, dataValue, referenceValue, value, listChanges: [{ kind, index, moveToIndex, dataValues, referenceValues, values }] }] }], objectsToAttach, objectsToDetach, resourceChanges: [{ resource, resourceURI, value, listChanges }] }` |
| `endRecording` | `recorder`, `as` | the change description, which `as` names |
| `isRecording` | `recorder` | boolean |
| `describeChange` | `change` | the change description as it is now |
| `applyChange`, `applyAndReverse` | `change` | the change description after applying it: empty, or reversed |
| `saveChange` | `change`, `uri` | the change description as emfjson, written from a resource at `uri` by Sapwood for Java's `ChangeFormat` |
| `loadChange` | `from`, `uri`, `as` | none. Writes the description `from` as emfjson at `uri` and reads it back as a new one, named `as`, with its references resolved |
| `command` | `kind` (`set`, `add`, `remove`, `move`, `replace`, `delete` or `compound`), `as`, and as the kind needs: `target`, `feature`, `value` or `values`, `index`, `unset: true` (for `set`), `commands` (names, for `compound`) | `{ canExecute }`. Makes a command, named `as`; Java EMF makes it with EMF.Edit's constructor for its kind and runs it inside EMF.Edit's `ChangeCommand`, so that it is undone by recording, as Sapwood undoes it. `set` takes `values` for every value of a many-valued feature, `value` otherwise. Needs `"requires": "edit"`, as do the next nine. The scenario has one editing domain, made on first use |
| `commandState` | `command` | `{ canExecute, canUndo, result, affectedObjects }` |
| `stackExecute` | `command` | none. Runs the command on the command stack; one that cannot execute leaves the stack as it is |
| `stackUndo`, `stackRedo` | none | none |
| `saveIsDone`, `flush` | none | none |
| `stackState` | none | `{ canUndo, canRedo, isSaveNeeded, undoCommand, redoCommand, mostRecentCommand, changes }`: commands by name, and how often the stack told its listeners it changed since the last `stackState` |
| `setReadOnly` | `resource`, `readOnly` | none. Marks the resource read-only, or not, for the domain's commands |
| `validate` | `target` | the diagnosis of the object and its contents: `{ severity, source, code, data, children }`, without messages, which name objects by their Java identities |
| `findResource` | `uri` | `{ "resource": name }` for the resource the set has under that URI, or null. Never loads or creates |
| `comparePackage` | `resource`, `nsURI`, optional `ignoreAnnotations` (sources), `classifiersByName`, `detailsByKey` | `{ "equal": boolean, "differences": [...] }`: whether the package the resource holds has the same canonical tree as the registered one, with at most ten differences as text |
| `isLoaded` | `resource` | boolean |
| `adapterCount` | `target` | how many adapters the object has, the recorder included |

`load` and `save` take `"file"`, a path in this directory, in place of a document: `load` reads the document from the file, handed over as its bytes so a number keeps every digit, and `save` answers `{ "sameAsFile": boolean }`. `fixtures/Ecore.json` is Java EMF's `Ecore.ecore` as emfjson-jackson writes it; the recorder regenerates it on every run. `fixtures/xmi/` holds XMI files Java EMF wrote, also regenerated on every run: `Ecore.ecore` from the EMF jar and the suite's metamodels, read and saved again, and instance documents built by `XmiFixtures.java`. The `xmi/round-trip-*` scenarios load each one and save it back. `fixtures/xmi/cambium/` is the exception: files from Cambium, kept as they are and never regenerated (see its README). `fixtures/xmi/library.genmodel` is also kept as it is: a genmodel in the form EMF's tools write it, for `xmi/round-trip-genmodel`. `metamodels/genmodel.ecore` is EMF's GenModel metamodel, with its references to Ecore by namespace URI (ADR 0043). `fixtures/tessera/` holds stores Tessera 2.5.0 partitioned, written by `TesseraFixtures.java` on every run, each with a JSON file of what Tessera and plain Java EMF read from it; `@emf-sapwood/storage` reads them in its tests (ADR 0056).

`save` and `load` need a resource whose URI ends in `.json`; on Java EMF that makes it an emfjson-jackson resource. Sapwood runs them as `saveEmfJson` and `loadEmfJson`. emfjson-jackson can resolve a loaded proxy while saving and Sapwood never does, so scenarios do not save a resource that holds one. See [ADR 0006](../docs/decisions/0006-emfjson.md).

`get` and the final state never resolve proxies; only `resolve` and `resolveAll` do. On Java EMF `resolve` is a resolving `eGet`; on Sapwood it is `await resourceSet.resolveFeature(...)`.

Generated IDs are random, so a trace never holds one: in `fragment`, `idOf` and `save` results each stands as `"<id:n>"`, numbered in order of first appearance in the scenario.

Values: JSON strings, numbers and booleans for attributes, `{ "ref": "name" }` for objects, arrays for many-valued features, `null`. `{ "uri": "nsURI#fragment" }` stands for an object of a registered metamodel, such as an Ecore data type or an enum literal. For attributes of other types: a string is a literal the runtime converts with the attribute's data type (`"5"` for an `ELong`, `"NaN"` for an `EDouble`), and is how a long, a big integer and a non-finite number appear in results; `{ "date": epochMilliseconds }` is a date; `{ "bytes": hex }` is a byte array; `{ "entry": featureName, "value": value }` is a feature map entry, its feature named in the class of the map. In mixed content the names `#text`, `#comment` and `#cdata` stand for the features of text, comments and CDATA sections. In results, an object with no name and no metamodel appears as `{ "unnamed": className }`, with `"proxy": uri` when it is a proxy.

A step may carry `"unordered": true` when Java EMF's notification order within it changes from run to run (so far only several generic types sharing one type parameter). The recorder writes such a step's notifications sorted, and the comparison sorts both sides.

## Trace format (phase 0)

```json
{
  "scenario": "containment/move-between-containers",
  "oracle": "Java EMF ecore 2.44.0, xmi 2.41.0",
  "steps": [
    { "result": true, "notifications": [ { "notifier": { "ref": "s1" }, "eventType": "ADD", "feature": "books",
      "featureID": 1, "oldValue": null, "newValue": { "ref": "b1" }, "position": 0, "wasSet": false, "touch": false } ] }
  ],
  "final": { "b1": { "eClass": "Book", "container": { "ref": "s1", "feature": "books" }, "features": { } } }
}
```

- Every step records the notifications delivered during it, to adapters on every named object, in delivery order. `featureID` is the feature's ID in the notifier's class. `position` is `-1` for `NO_INDEX`.
- A step that throws records `"error": { "kind": ... }` instead of a result. Kinds are neutral: `IndexOutOfBounds`, `IllegalArgument`, `WrongType`, `Unsupported`, `IllegalState`. Java EMF's `WrappedException` around a `ParseException` (a literal that does not parse) is recorded as `IllegalArgument`.
- `final` lists every named object's class, container and the value of each feature for which `eIsSet` is true, plus its proxy URI if it is a proxy.
- Resources notify too: their notifier is `{ "resource": name }`, `feature` is null and `featureID` is Java EMF's resource feature ID. `resources` lists each resource's URI and final contents.

### Canonical tree

`dumpPackage` results and `metamodels/*.json` use one tree form: each object is `{ "$id": fragment, "eClass": classURI, feature: value, ... }` with the features that are neither derived nor transient and are set, in feature ID order. Contained objects nest. Other references are `{ "$ref": fragment }` inside the same resource or `{ "$ref": uri }` outside it. Fragments in a package are name-based: a named object uses its name (`name.n` when n earlier siblings share it), an annotation uses `%source%` with `/` written as `%2F`, and an unnamed object such as a generic type uses `@feature` or `@feature.index`. This form is test infrastructure only; emfjson replaces it as the interchange format in phase 1.

## Deviations

[`deviations.md`](deviations.md) lists accepted differences from Java EMF. Each has a machine-readable entry in `deviations.json` that overrides the expected trace for the affected steps.

## Scenario families

Bootstrap, Containment, Opposites, Lists, Feature maps, Unsettable and defaults, Generics, Notifications, Data types, XMI and emfjson, Proxies, Change model, Versions and migration, Sync. See the specification's Conformance testing section for examples in each.

## Scenarios for add-on packages

A scenario with `"requires": "<name>"` in its header uses steps the core does not have. Java EMF records it like any other. On the TypeScript side the core's conformance test skips it, and the add-on's test runs it on the core's runner with its own steps: `@emf-sapwood/xmi` runs those that require `xmi`, `@emf-sapwood/change` those that require `change`, `@emf-sapwood/edit` those that require `edit`, and `@emf-sapwood/validation` those that require `validation`.

An object that an editing command took out of the model is held by that command's change description, which Java EMF's change model contains and Sapwood's only refers to (ADR 0021). Java's final state counts such an object as having no container.

A resource diagnostic in a notification is recorded as `{ "diagnostic": kind }`, for example `DanglingHREF`: the kind is Java EMF's class name without `Exception`, and message texts are not compared.
