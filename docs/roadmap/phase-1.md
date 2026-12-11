# Phase 1 · Core runtime — status

Scope (specification, Roadmap): bootstrap, EObject, EList, containment and opposites, notifications, emfjson; Java and TypeScript conformance harnesses.

Gate: bootstrap, containment, opposite and list scenarios pass.

**Gate passed on 2026-12-11**, declared by the user. All 116 scenarios pass against traces recorded on Java EMF 2.44.0, among them the four families the gate names: 5 bootstrap, 10 containment, 6 opposite and 12 list scenarios. Six deviations are accepted (`conformance/deviations.md`). Phase 1 is complete; work continues in [phase-2.md](phase-2.md).

Phase 0 already built much of this as a spike; see [phase-0.md](phase-0.md). This table tracks what phase 1 adds.

| Item | Status | Evidence |
| --- | --- | --- |
| `eContents`, `eAllContents`, `eCrossReferences` | Done | `contents/*` |
| Adapters: add, remove, `REMOVING_ADAPTER`, delivery switch | Done | `adapters/add-remove-deliver`, ADR 0005 |
| `EContentAdapter` | Done | `adapters/content-adapter`, `adapters/content-adapter-resolve`, ADR 0005 |
| Notifications family: event order and touch events across more cases | Done | `notifications/batch-opposites`, `notifications/touch-and-no-change`, `notifications/deliver-off`; ADR 0003 |
| Resource events (`LOADED`, `UNLOADED`, `IS_MODIFIED`), `isModified` | Done | Modified state and tracking: `resources/modified-state`, `emfjson/modified-state`, ADR 0010. Unload: `resources/unload`, `emfjson/unload`, ADR 0011 |
| Batch operations on resource contents: `addAll`, `set`, `removeAll`, `move`, `clear` | Done | `resources/contents-batch`, `resources/contents-batch-moves`; ADR 0010 |
| Cases left unrecorded earlier: a resource without a URI, resolving in a tracking resource, unloading a resource that generates IDs | Done; D6 accepted | `resources/no-uri`, `resources/tracking-resolve`, `resources/unload-generated-ids`; ADRs 0009, 0010, 0011 |
| `URI` class: parts, resolve, deresolve, editing, escaping | Done | ADR 0009, the six `uri` scenarios. `Resource.uri` is a `URI` and can be assigned (`resources/set-uri`); proxy URIs are `URI`s |
| ID fragments (`iD` attribute) | Done | `resources/id-fragments`, `emfjson/id-fragments`, `emfjson/save-ids`, `emfjson/load-ids`; ADR 0004 |
| `URIHandler` and the in-memory handler; formats by content type and extension; `load` and `save` on resources | Done | ADR 0007, `packages/core/test/storage.test.ts`. Sapwood's own design, so unit tests in place of scenarios |
| emfjson reader and writer, with `load` and `save` scenario steps | Done for objects and references | `emfjson/*`, ADR 0006. `saveEmfJson` and `loadEmfJson`; oracle is emfjson-jackson 2.3.0 |
| Resource IDs (`getID`, `setID`), generated IDs (`useUUIDs`), emfjson `OPTION_USE_ID` | Done | `resources/explicit-ids`, `resources/generated-ids`, `emfjson/save-resource-ids`, `emfjson/save-generated-ids`, `emfjson/load-ids-option`; ADR 0008 |
| Deviations for two Java EMF accidents: a proxy resolved in only one of the places that state a type, and an operation of another class run by its number | Done | D4 and D5 in `conformance/deviations.md`; ADR 0003, ADR 0013 |
| emfjson: malformed documents on the oracle | Done: accepted as deviation D3; they cannot be recorded | `conformance/deviations.md`, ADR 0006, `packages/core/test/emfjson.test.ts` |
| Derived and volatile features without behavior are stored | Done | `derived/stored-attributes`, `derived/stored-references`, `derived/resolve-proxies`, `emfjson/derived-features`; ADR 0003 |
| Data type conversion needed by emfjson (the full `EFactory` conversion is phase 2) | Done, except `EBigDecimal` and single precision for `EFloat` | `emfjson/save-values`, `emfjson/load-values`, ADR 0006 |
| emfjson as text: a parser that keeps integers above 2^53 exact | Done | `parseEmfJson`, ADR 0007 |
| Bootstrap check by loading `Ecore.ecore` | Done | `bootstrap/ecore-file`, through emfjson (`fixtures/Ecore.json`); ADR 0012 lists how the file differs from the built-in package on Java EMF |
| `eInvoke` and operations | Done | `operations/*`; ADR 0013. Bodies come from subclasses (`eDerivedInvoke`), later from generated code |
| Test files covered by `npm run typecheck` | Done | `packages/core/tsconfig.test.json`; the sources are still checked on their own, without Node's types |

All scenarios pass: 116 scenarios, all recorded on Java EMF 2.44.0; the nineteen `emfjson` ones also on emfjson-jackson 2.3.0.

## Decisions waiting

From the specification's open questions; they did not block the gate and carry over to phase 2:

- **First consuming project**: which project adopts the runtime first. The specification asks for this before phase 1 work goes far, because it tests the public API.
- **EMF baseline**: the oracle is Java EMF 2.44.0 (XMI 2.41.0) and emfjson-jackson 2.3.0 today; how behavior changes in later releases are tracked is open.
