# 0024 · Version detection and the multi-version registry

Date: 2026-12-12 · Status: accepted

## Context

The specification follows Cambium's identity rule: a root nsURI of the form `http://host/…/packageId/version` names exactly one metamodel version. The registry holds several versions at once, and a document older than the version the application requires is refused with a typed `VersionMismatch` before it is read, or, with `readOnlyOlderVersions`, read as a read-only model of its own version. Java EMF has no version detection, so there is nothing to record: this is Sapwood's own design, covered by unit tests.

## Decision

- **Versions** (`versions.ts`): `parseVersion` takes `major.minor.patch` with no leading zeros; `compareVersions` compares segment by segment as numbers. `versionOf(nsURI)` splits a namespace URI whose last path segment is a version into its family (the URI without that segment) and its version; any other namespace URI, such as Ecore's, has no version.
- **Registry**: packages are still keyed by namespace URI, so several versions of a family are registered side by side. `versions(nsURI)` lists the registered versions of its family, the parent's included, oldest first. `require(nsURI)` declares the version an application requires for that family; `requiredVersion` looks it up, a registry's own requirement winning over its parent's. A namespace URI without a version cannot be required.
- **Detection**: a `ResourceFormat` can tell the namespace URI of a document's first root, `rootNsURI(contents)`, from as little of it as it takes. XMI reads the document element, or the first element under `xmi:XMI`, and its namespace declarations; emfjson takes the package part of the first `eClass` key. Either gives null when it cannot tell (a document written without types, a malformed one), and the document is then not checked: the full load reports what is wrong.
- **Loading**: `Resource.load(options)` checks the root's version against the requirement before the format reads anything. An older document rejects with `VersionMismatch` (`kind` `"VersionMismatch"`, `found` and `required` namespace URIs) and the resource stays not loaded, so it can be loaded again with the option. A newer document, or one at the required version, loads as before.
- **Read-only**: with `readOnlyOlderVersions`, the document is read against its own version, which must be registered, and the resource becomes read-only: `isReadOnly` is true, its objects are frozen as registered packages are, and its contents refuse changes. Unloading ends it.

## Consequences

- Only the first root is checked. A document whose roots come from several families is checked by the first one's.
- A document loaded on demand while resolving a proxy is refused like any failed load: the resource counts as loaded, with the mismatch in its `errors` (ADR 0020).
- A document newer than any registered version fails as an unknown package, as before. What an application built on generated classes does with a newer document is still an open question in the specification. Superseded by ADR 0066: newer documents are refused with a typed `VersionMismatch`, or read read-only with `readOnlyNewerVersions`.
- `ErrorKind` gains `"VersionMismatch"`, which no conformance trace uses.
- The message for writing a frozen object now names both causes: a registered package or a read-only resource.
