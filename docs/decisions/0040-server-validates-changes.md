# 0040. The server rejects changes that add validation errors

## Context

The protocol's `reject` names three reasons: conflict, validation and permission. Until now the reference server rejected as `validation` only a change it could not read, or one about objects outside the resource. It never ran Java EMF's validation on the model a change leaves behind.

Rejecting every change that leaves the document with any error would make a model impossible to build up a step at a time: an object with required features is invalid from the moment it is added until they are set, and each command is its own transaction. A document may also already hold errors, from before validation was on or from a change validated against other rules.

## Decision

- **Opt-in:** a `Workspace` validates changes when `setValidating(true)` is called, and the reference server does so when started with `--validate`. It is off by default, so existing setups behave as before.
- **What counts:** after a change is applied, the server runs Java EMF's `Diagnostician` on each root of the document and keeps the leaf diagnostics with severity `ERROR`. Two errors are the same when they have the same source, code and data, with each object in the data named by its class and ID and each feature by name. Errors are counted, so a second error of the same kind on the same object counts as new.
- **When to reject:** a change is rejected with reason `validation` when the document has an error after it that it did not have before. The change is undone first: it is applied and turned into its own reverse with `applyAndReverse`, which is applied again to undo it. The rejection's diagnostics are the new errors' messages, which name objects by class and ID.
- **What passes:** a change that leaves the errors as they were, or removes some, is applied. An error the document already had never blocks another change.
- **Client side:** `@emf-sapwood/sync` already drops a command rejected for a reason other than conflict and reports it to `onDropped` with the reason and diagnostics, rebasing what came after it. No change was needed there.

## Consequences

- With `--validate`, an object with required features has to be added together with values for them, in one command (or a compound command), or the server rejects it.
- Validation runs on the whole document for every change, twice (before and after). That is fine for the reference server's test documents; a production server would validate only what a change touches.
- Only Java EMF's built-in checks run, as no `EValidator` is registered for dynamic packages. A server with generated packages and their validators would apply theirs too.
- Every end-to-end scenario now runs against a validating server, and passes. The new scenario `end-to-end/validation-rejected` adds a part whose ID another part has: the server rejects it, the client drops it and goes back to the server's document, and its next change is accepted. `WorkspaceValidationTest` covers errors the document already had, fixes, and validation being off.
