# Phase 0 · Spike — status

Goal: prove the core design (feature IDs, slot storage, typed notifications, containment and opposite handling, async proxies) against the first recorded traces.

Gate: core design proven against the first recorded traces.

| Item | Status | Evidence |
| --- | --- | --- |
| Java harness records traces on Java EMF | Done | `java/sapwood-conformance-harness`, ADR 0002 |
| TypeScript harness replays scenarios against traces | Done | `packages/core/test/conformance` |
| Ecore bootstrap, `EClass.eClass() === EClass` | Done | `bootstrap/ecore-package` (generics and annotations excluded) |
| Feature IDs, including multiple inheritance | Done | `bootstrap/*-feature-ids` |
| Slot storage, `eIsSet` and unsettable features | Done | `unsettable/*`, ADR 0003 |
| `EList` with unique, move, batch and index rules | Done | `lists/*` |
| Containment and opposites, with notification order | Done | `containment/*`, `opposites/*` |
| Containment cycles | Done | Rejected, as the spec requires; Java EMF allows them (accepted deviation D1) |
| Async proxies | Not started | Needs resources and URIs, and `resolve` steps in the scenario format |
| Generic types and annotations in the bootstrap | Not started | Needed for a full `Ecore.ecore` comparison |

All scenarios pass: 36 scenarios, all recorded on Java EMF 2.44.0.
