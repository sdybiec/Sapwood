# Metamodel versions

A metamodel changes over time, and documents written with an older version stay around. Sapwood follows Cambium's rules: a package's namespace URI ends in its version (`http://example.org/library/2.4.0`), a published version never changes, and migration runs on the server, never in the TypeScript runtime.

## Detecting a document's version

Before it reads a document, a resource reads just enough of it to find the root namespace URI: the XMI root element, or the first `eClass` in emfjson. It then checks that version against what the application declared in the package registry:

```ts
import { VersionMismatch } from "@emf-sapwood/core";

registry.require("http://example.org/library/2.4.0");   // the oldest version it edits
registry.allowUpTo("http://example.org/library/2.4.0"); // the newest version it works with

try {
  await resource.load();
} catch (error) {
  if (error instanceof VersionMismatch) {
    // error.found, error.required, and error.direction: "older" or "newer"
  }
}
```

A document is never half-loaded: a version mismatch is reported before any object is created. A document newer than every registered version of its family is always refused.

## Viewing instead of refusing

- `load({ readOnlyOlderVersions: true })` reads an older document against its own metamodel version, registered beside the current one, as a read-only dynamic model.
- `load({ readOnlyNewerVersions: true })` does the same for a newer document, when that newer metamodel is registered; the application fetches it from the server by namespace URI first. The core fetches nothing itself.

## With generated classes

An application built on generated classes works only with the version it was generated from. The evolution module that [`@emf-sapwood/codegen`](/packages/codegen) generates for a Cambium model evolution declares this in one call, and registers the older versions for detection:

```ts
import { allowUpToNewestVersion, registerDocuments, registerOlderVersions } from "./generated/versions.js";
import { xmiFormat } from "@emf-sapwood/xmi";

registerOlderVersions(registry);
allowUpToNewestVersion(registry);           // { requireNewest: true } also refuses older documents
registerDocuments(xmiFormat, registry);     // every version's file extension and content type
```

To edit a newer document, the application needs a release with the new generated package.

## Upgrading older documents

Cambium upgrades a document on the server, one version at a time, and the runtime loads the result. With [`@emf-sapwood/sync`](/packages/sync), `client.upgrade(uri)` upgrades a document the server holds, and `client.upgradeDocument(document)` one it doesn't; both return Cambium's report. [Running a server](/operate/running-a-server) covers the server's side.
