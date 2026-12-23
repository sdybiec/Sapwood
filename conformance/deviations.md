# Deviations from Java EMF

Accepted, deliberate differences between Sapwood for TypeScript and the Java EMF oracle. An entry that affects a scenario has a matching record in `deviations.json`, which states the expected Sapwood result for the affected steps so the scenario stays green. An entry whose cases cannot be recorded on the oracle has no scenario and names the unit tests that cover Sapwood's side.

## D1 · Containment cycles are rejected

- **Scenario**: `containment/cycle-rejected`, steps 5 and 7, and the final state.
- **Java EMF**: adding an object to a containment feature of one of its own descendants succeeds and creates a cycle, as does adding an object to its own containment list. Recorded on Java EMF 2.44.0.
- **Sapwood**: the operation throws `IllegalArgument` and changes nothing, as the specification's containment rule 3 requires.
- **Reason**: a cycle makes the containment tree unbounded, so `eAllContents`, serialization, deletion and resource membership never terminate or are undefined. Rejecting it early costs one walk up the container chain.
- **Status**: accepted (December 2026). The specification keeps rule 3.

## D3 · Malformed emfjson documents are rejected

The number D2 was used for a proposed deviation that was withdrawn (cross-resource containment now follows Java EMF) and is not reused.

- **Scenario**: none. emfjson-jackson 2.3.0 drops data silently for some of these documents and does not terminate for others (`null` in place of a list, or inside one), so they cannot be recorded. Covered by `packages/core/test/emfjson.test.ts`.
- **emfjson-jackson**: a root without `eClass` or with an unknown class, a contained object of an abstract type without `eClass`, and a `$ref` with a resource part and no `eClass` are dropped silently; a document that is a string or number gives an empty resource; one object or `null` where a list is expected, or `null` in a list, sent it into an endless loop. Each observed once while recording.
- **Sapwood**: throws `IllegalArgument` for a missing or unknown `eClass` where one is needed, a document that is not an object or array, and a non-list or `null` where a list is expected. A `$ref` with a resource part and no `eClass` becomes a proxy of the reference's type. A property with no persisted feature is skipped and reported in `resource.errors`.
- **Reason**: silently dropped data is a loss the caller cannot see, and a load that never returns cannot be reproduced at all. Rejecting the document names the problem at the point it occurs.
- **Status**: accepted (December 2026). The full table is in ADR 0006.

## D4 · A classifier proxy resolves everywhere a type states it

- **Scenario**: `generics/proxy-types`, steps 28, 29, 31, 33, 34 and 36, and the final state.
- **Java EMF**: a type is stated in up to three places: the holder's `eType` (or its entry in `eSuperTypes` or `eExceptions`), the generic type's `eClassifier`, and the generic type's raw type. Resolving a proxy resolves only the place that was asked. After `eSuperTypes` is resolved, `eClassifier` still holds the proxy; after `eType` is resolved, `eClassifier` and the raw type still hold it; after `eClassifier` is resolved, the raw type still holds it. Recorded on Java EMF 2.44.0.
- **Sapwood**: resolving any one of them resolves all of them in the same step. Each sends its own `RESOLVE`, always in this order: the generic type's `eClassifier`, its `eRawType`, then the holder's `eType` or list entry. Resolving a place that is already resolved sends nothing.
- **Reason**: Java EMF's result is an accident of what it caches, not a design: `eType` and `eGenericType.eClassifier` name the same classifier and should never disagree about whether it is a proxy.
- **Status**: accepted (December 2026). This replaces the decision of 2026-12-10 to reproduce it. The other direction, resolving through the generic type, is covered by `packages/core/test/proxies.test.ts`.

## D5 · An operation of another class is refused on Ecore's objects

- **Scenario**: `operations/invoke-ecore`, steps 52 to 61, 63, 69, 70, 71 and 73.
- **Java EMF**: `eInvoke` on one of Ecore's own objects finds the operation by its number in the class that declares it, and runs whichever operation of the object's class has that number. `EObject.eResource` (number 2 in `EObject`) invoked on a class runs `getClassifierID` (number 2 in `EClass`); `EObject.eIsProxy` invoked on a factory creates an object. Recorded on Java EMF 2.44.0.
- **Sapwood**: an operation that is not among the object's class's operations (`eAllOperations`) throws `IllegalArgument` and runs nothing, which is what a dynamic object already does, in Sapwood and in Java EMF. `EObject`'s operations count as another class's, since Ecore's classes do not list `EObject` as a super type.
- **Reason**: the result depends on how operations happen to be numbered and has nothing to do with the operation that was asked for.
- **Status**: accepted (December 2026).

## D6 · A resource always has a URI

- **Scenario**: `resources/no-uri`, steps 12, 13, 14, 19, 21, 23 and 24.
- **Java EMF**: `setURI(null)` is accepted and notifies. The resource then has no URI. Its fragments and `getEObject` still work, and a reference to one of its objects from another resource is saved as a bare fragment (`#/0/@main`), which reads back as an object of the referring resource. Any lookup in the resource set (`getResource`) throws `NullPointerException` while such a resource is in it, and so does `unload`, which stops halfway: the roots are removed but the objects are not turned into proxies. Recorded on Java EMF 2.44.0 and emfjson-jackson 2.3.0; the unload is left out of the scenario because of the state it leaves.
- **Sapwood**: assigning null throws `IllegalArgument` and changes nothing. `Resource.uri` is typed as never null.
- **Reason**: Java EMF does not work without a URI: lookups and unload fail, and saved references silently point at the wrong resource. There is no behavior here worth reproducing.
- **Status**: accepted (December 2026).

## D7 · Data types that stand for Java classes

- **Scenarios**: `datatypes/bytes-and-others`, steps 11 to 14, 17 and 18; `datatypes/dynamic`, steps 92 and 93.
- **Java EMF**: `EJavaClass` loads the named class and fails for a name it cannot load. `EJavaObject` is written with Java serialization, null included (`ACED000570`). A data type of a dynamic package whose instance class cannot be loaded reads every literal as null. Recorded on Java EMF 2.44.0.
- **Sapwood**: an `EJavaClass` value is the class name, unchecked. `EJavaObject` has no literal form: null is written as null and any literal is refused. A data type whose instance class the runtime has no conversion for is refused with `IllegalArgument` until one is registered with `EFactory.setConversion`; reading it as null would drop data silently. An app can opt a package in to keeping such values as text with `keepUnknownDataTypesAsText` (ADR 0059).
- **Reason**: there are no Java classes and no Java serialization outside a JVM, and "cannot be loaded" is true of every class there.
- **Status**: accepted (December 2026).

## D8 · A document type declaration is refused

- **Scenario**: `xmi/load-doctype`, steps 1, 2, 4, 5, 7, 8, 10 and 11.
- **Java EMF**: an XMI document with `<!DOCTYPE …>` is read, and entities its internal subset declares are expanded in attribute values and text. Recorded on Java EMF 2.44.0.
- **Sapwood**: the document is refused with an `XMI` error in the resource's errors and nothing of it is read; the load throws `IllegalArgument` and the resource is loaded and empty.
- **Reason**: the specification asks for a reader with no DTD and no external entities, which closes entity expansion and external fetches as ways to attack a reader. XMI documents written by EMF never have a document type declaration.
- **Status**: accepted (December 2026).

## D9 · A member's list returns the value it replaced

- **Scenario**: `featuremaps/group-changes`, steps 20, 24 and 26.
- **Java EMF**: `set(index, value)` on the list of a feature that belongs to a feature map returns the replaced feature map entry, although the list's elements are the values. Recorded on Java EMF 2.44.0.
- **Sapwood**: the list returns the replaced value, as every other list does. The notifications are Java EMF's.
- **Reason**: an entry is not an element of that list; returning one breaks the list's type and looks like an accident of how Java EMF builds the list.
- **Status**: accepted (December 2026).

## D10 · Undoing a move between feature map entries keeps the value

- **Scenarios**: `change/apply-feature-map-moves` and `edit/feature-map-moves`, from the first change recorded or undone; `change/apply-feature-map-opposites`, the last change.
- **Java EMF**: applying a recorded change that moves a value from one member of a feature map to another, or to another object's map, does not put it back reliably. A contained object goes back and is moved again at once, so undo has no effect; applied once more, the object, or another one of the list, is in no list at all. For a reference with an opposite, applying the reversed change fails with `IndexOutOfBounds`. Recorded on Java EMF 2.44.0.
- **Sapwood**: undo puts the value back where it was, and redo moves it again.
- **Reason**: undo that loses objects is of no use, and no application can depend on it. The notifications otherwise follow Java EMF's order.
- **Status**: accepted (December 2026).
