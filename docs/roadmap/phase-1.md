# Phase 1 · Core runtime — status

Scope (specification, Roadmap): bootstrap, EObject, EList, containment and opposites, notifications, emfjson; Java and TypeScript conformance harnesses.

Gate: bootstrap, containment, opposite and list scenarios pass.

Phase 0 already built much of this as a spike; see [phase-0.md](phase-0.md). This table tracks what phase 1 adds.

| Item | Status | Evidence |
| --- | --- | --- |
| `eContents`, `eAllContents`, `eCrossReferences` | Done | `contents/*` |
| Adapters: add, remove, `REMOVING_ADAPTER`, delivery switch | Done | `adapters/add-remove-deliver`, ADR 0005 |
| `EContentAdapter` | Done | `adapters/content-adapter`, `adapters/content-adapter-resolve`, ADR 0005 |
| Notifications family: event order and touch events across more cases | Open | |
| Resource events (`LOADED`, `UNLOADED`, `IS_MODIFIED`), `isModified` | Open | |
| `URI` class: resolve, deresolve, relative references | Open | |
| ID fragments (`iD` attribute) | Open | |
| `URIHandler` and the in-memory handler; `load` and `save` on resources | Open | |
| emfjson reader and writer, with `load` and `save` scenario steps | Open | Needs emfjson-jackson in the Java harness |
| Data type conversion needed by emfjson (the full `EFactory` conversion is phase 2) | Open | |
| Bootstrap check by loading `Ecore.ecore` | Open | Depends on a reader; today the check is the package dump in `bootstrap/ecore-package` |
| `eInvoke` and operations | Open | |
| Test files covered by `npm run typecheck` | Open | |

All scenarios pass: 70 scenarios, all recorded on Java EMF 2.44.0.

## Decisions waiting

From the specification's open questions:

- **First consuming project**: which project adopts the runtime first. The specification asks for this before phase 1 work goes far, because it tests the public API.
- **EMF baseline**: the oracle is Java EMF 2.44.0 (XMI 2.41.0) today; how behavior changes in later releases are tracked is open.
