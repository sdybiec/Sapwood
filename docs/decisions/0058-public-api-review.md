# 0058. The public API, reviewed and checked

Status: accepted (December 2026).

## Context

The specification promises semantic versioning from 1.0, and says anything not exported from a package's index is internal. Before 1.0 the public API of the eleven packages needs a review, and afterwards each change to it needs to be visible, so a breaking change is not made by accident. The published declaration files are what users compile against, so they are the API that counts.

A first look found that the rule "not exported means internal" did not hold for class members: an exported class carried every method other classes of its package called. `SyncClient` and `SyncedResource` published 19 `internal…` methods; the metaobject classes of the core published the hooks they use to keep each other in step (`eResolving`, `eReleaseContained`, `eSyncType` and about twenty more); `ChangeDescription`'s changes published `settle()` and `ListChange.of`. Four types used in public signatures were not exported at all.

## Decision

- **An API report per package.** `scripts/api/report.mjs` runs API Extractor on each package's built declarations and writes `api/<package>.api.md`. CI runs it with `--check` after the build and fails when a report differs from the API, so a pull request that changes the public API also changes its report, in the same diff. Missing doc comments and links to members are not reported: they do not change the API.
- **Internal members are tagged `@internal` and stripped** from the declaration files (`stripInternal` in `tsconfig.base.json`). They stay callable inside their package, which is compiled from source, and are invisible to users. The rule in the specification now reads: anything not exported from a package's index, or tagged `@internal`, is internal.
- **The review's changes:**
  - Stripped: the core's metaobject hooks and slot accessors (the `protected` `eDerivedGet`, `eDerivedInvoke` and `eDerivedIsSet`, which generated classes override, stay public), the sync client's `internal…` members, and `settle()` and `ListChange.of` in the change package.
  - Renamed: `ResourceSet.internalResolveLoaded` is `ResourceSet.resolveLoaded(object, feature)`, a public operation: it replaces the proxies of one reference whose resources are already loaded, without loading any, and takes a feature or its name as `resolveFeature` does. The storage package's Tessera reader uses it.
  - Exported: `FeatureCommand`, the base class of the feature commands, whose `owner`, `feature` and `domain` users read; and `CodegenPluginContext` and `CodegenDevServer`, the shapes the build plugin's hooks take.
- **Kept as they are:** `ChangeDescription`'s mutable `objectChanges`, `objectsToAttach`, `objectsToDetach` and `resourceChanges`, which Java EMF's change model exposes the same way; `ETypedElement.eResolvedType`, which the XMI package uses and Java EMF has too; and the small `acceptAttribute` helper in the storage package.

## Consequences

- Code that called a stripped member still runs, but no longer compiles against the published types. Only `internalResolveLoaded` had a reason to be called from outside; its new name is in the changelog.
- A change to a report is the signal to decide, before 1.0, whether the change is a patch, a minor or a major version, and after 1.0, to follow semantic versioning.
- After `npm run build`, `node scripts/api/report.mjs` updates the reports; commit them with the change.
