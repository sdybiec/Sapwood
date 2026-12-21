# Concepts

Sapwood for TypeScript follows Java EMF's model. If you know EMF, most of this page will be familiar; the [specification](/reference/specification) is the full account.

## Metamodels and packages

A metamodel is an Ecore `EPackage` of classes, data types and enums. Sapwood builds Ecore's own metamodel from itself at start-up (`EcorePackage`), so a metamodel loaded at runtime and one generated into code are the same kind of object.

- Load a metamodel from an `.ecore` file with [`@emf-sapwood/xmi`](/packages/xmi), or from emfjson with the core.
- Register its package in a `PackageRegistry`, keyed by its namespace URI (`nsURI`). Each `ResourceSet` has its own registry, which falls back to the global one.
- Or generate typed classes with [`@emf-sapwood/codegen`](/packages/codegen): the generated package registers itself when it is imported.

## Objects and features

Every model object is an `EObject` of an `EClass`. Its values live in slots indexed by feature ID, and behavior (computed derived features, operations) lives on the class.

- **Reflective access:** `eGet(feature)`, `eSet(feature, value)`, `eIsSet`, `eUnset`, by feature object or name.
- **Containment:** an object has at most one container. Adding it to another containment list moves it, as in Java EMF.
- **Opposites:** setting one end of a bidirectional reference updates the other end.
- **Lists:** many-valued features are `EList`s that keep EMF's rules for uniqueness, moves and notifications.
- **Feature maps** for XML Schema groups and mixed content are supported.

## Notifications and adapters

Every change to a feature sends one typed `Notification` to the object's adapters. A call that changes several features, such as setting one end of an opposite, sends one per feature changed, in Java EMF's order. The UI bindings in [`@emf-sapwood/signals`](/packages/signals) and [`@emf-sapwood/react`](/packages/react) are built on these notifications.

## Resources, URIs and proxies

- A `Resource` holds a document's root objects, under a `URI`. A `ResourceSet` holds the resources that refer to each other.
- Formats are registered by file extension: emfjson is built in, XMI comes from `@emf-sapwood/xmi`.
- Where documents are read from and written to is up to `URIHandler`s: in memory in the core, and over `http(s)`, the browser's Origin Private File System, IndexedDB or local files in [`@emf-sapwood/storage`](/packages/storage).
- A reference to an object in another document is a proxy until it is resolved. Resolution is asynchronous (`resourceSet.resolveFeature`, `resolveAll`), since loading the other document may need the network.

## Changes, commands and undo

- [`@emf-sapwood/change`](/packages/change) records changes as Java EMF's `ChangeDescription` and applies, reverses and serializes them in the Sapwood Protocol's change format.
- [`@emf-sapwood/edit`](/packages/edit) adds commands, a command stack with undo and redo, and an editing domain.
- [`@emf-sapwood/validation`](/packages/validation) checks a model against its metamodel's constraints.
- [`@emf-sapwood/sync`](/packages/sync) keeps resources in step with a server that speaks the Sapwood Protocol, offline included.

## Errors

Sapwood throws `SapwoodError`s with a `kind`, such as `IllegalArgument` for a call EMF would reject, and typed subclasses where a caller acts on the error, such as `VersionMismatch`.
