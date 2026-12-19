# 0066. Newer documents in older apps

Date: 2026-12-19 · Status: accepted

## Context

ADR 0024 checks a document's version against the version an application requires, so an older document is refused with a typed `VersionMismatch` or, with `readOnlyOlderVersions`, read read-only. A newer document was not checked: it loaded if its version was registered and otherwise failed as an unknown package, with a generic error. An application built on generated classes, such as Bindery, works only with the version it was generated from; it needs a release with the new npm package to edit a newer document (the specification's open question "Newer documents in older apps"). Java EMF has no version detection, so there is nothing to record; this is Sapwood's own design, covered by unit tests.

## Decision

Refuse newer documents by default, and let an application opt in to viewing them read-only.

- **Allowed versions**: `PackageRegistry.allowUpTo(nsURI)` declares the newest version of a family the application works with, and `newestAllowed(nsURI)` looks it up, a registry's own limit winning over its parent's, as `require` and `requiredVersion` do for the oldest. A namespace URI without a version cannot be allowed.
- **Refusal**: `Resource.load` checks, before reading anything and after the check for older documents:
  - a document newer than every registered version of its family is refused with a `VersionMismatch` naming the newest registered version, whatever the options, as there is no metamodel to read it with;
  - a document newer than the newest version allowed is refused with a `VersionMismatch` naming that version, even when its own version is registered.
  The resource stays not loaded, so it can be loaded again with the option.
- **Viewing**: with the `readOnlyNewerVersions` load option, a document newer than the newest version allowed is read against its own version, which must be registered, and the resource is read-only as with `readOnlyOlderVersions`. The core fetches nothing: an application registers the newer metamodel itself, for example from the server, which serves metamodels by namespace URI.
- **Direction**: `VersionMismatch` gains `direction`, `"older"` or `"newer"`, and its message says which. Its `required` is the version checked against: the one required for an older document, the newest allowed or registered for a newer one. The constructor's new third parameter defaults to `"older"`.

## Consequences

- A newer document that used to fail as an unknown package now gets a typed `VersionMismatch` when other versions of its family are registered. A family with no registered version is not checked, as before.
- Without `allowUpTo`, a newer document whose version is registered still loads for editing, so generic tools working with dynamic models are unchanged. An application built on generated classes calls `allowUpTo` with its generated package's namespace URI to get the refusal.
- The two read-only options are independent: `readOnlyOlderVersions` does not open a newer document, nor `readOnlyNewerVersions` an older one.
- Importing a generated package changes no registry setting. The generated evolution module's `allowUpToNewestVersion(registry, { requireNewest })` declares the limit in one call: each package of the newest model version is allowed up to its own version, and, with `requireNewest`, required at it too, so older documents are refused as well.
