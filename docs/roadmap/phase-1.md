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
| Resource events (`LOADED`, `UNLOADED`, `IS_MODIFIED`), `isModified` | Partly | Loading and saving notify as Java EMF does (`emfjson/*`); the modified state is not tracked, and there is no unload |
| `URI` class: resolve, deresolve, relative references | Partly | Internal helpers in `uri.ts`, recorded through `emfjson/save-cross-resource` and `emfjson/load-references`; no public class yet |
| ID fragments (`iD` attribute) | Done | `resources/id-fragments`, `emfjson/id-fragments`, `emfjson/save-ids`, `emfjson/load-ids`; ADR 0004 |
| `URIHandler` and the in-memory handler; formats by content type and extension; `load` and `save` on resources | Done | ADR 0007, `packages/core/test/storage.test.ts`. Sapwood's own design, so unit tests in place of scenarios |
| emfjson reader and writer, with `load` and `save` scenario steps | Done for objects and references | `emfjson/*`, ADR 0006. `saveEmfJson` and `loadEmfJson`; oracle is emfjson-jackson 2.3.0 |
| Resource IDs (`getID`, `setID`), generated IDs (`useUUIDs`), emfjson `OPTION_USE_ID` | Done | `resources/explicit-ids`, `resources/generated-ids`, `emfjson/save-resource-ids`, `emfjson/save-generated-ids`, `emfjson/load-ids-option`; ADR 0008 |
| emfjson: malformed documents on the oracle | Open | ADR 0006 lists what is not recorded |
| Derived and volatile features without behavior are stored | Done | `derived/stored-attributes`, `derived/stored-references`, `derived/resolve-proxies`, `emfjson/derived-features`; ADR 0003 |
| Data type conversion needed by emfjson (the full `EFactory` conversion is phase 2) | Done, except `EBigDecimal` and single precision for `EFloat` | `emfjson/save-values`, `emfjson/load-values`, ADR 0006 |
| emfjson as text: a parser that keeps integers above 2^53 exact | Done | `parseEmfJson`, ADR 0007 |
| Bootstrap check by loading `Ecore.ecore` | Open | Depends on a reader; today the check is the package dump in `bootstrap/ecore-package` |
| `eInvoke` and operations | Open | |
| Test files covered by `npm run typecheck` | Open | |

All scenarios pass: 93 scenarios, all recorded on Java EMF 2.44.0; the seventeen `emfjson` ones also on emfjson-jackson 2.3.0.

## Decisions waiting

From the specification's open questions:

- **First consuming project**: which project adopts the runtime first. The specification asks for this before phase 1 work goes far, because it tests the public API.
- **EMF baseline**: the oracle is Java EMF 2.44.0 (XMI 2.41.0) and emfjson-jackson 2.3.0 today; how behavior changes in later releases are tracked is open.
