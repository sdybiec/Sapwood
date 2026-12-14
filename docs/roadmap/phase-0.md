# Phase 0 · Spike — status

Phase 0 is complete. Phase 1 followed ([phase-1.md](phase-1.md)) and is complete too; so is phase 2 ([phase-2.md](phase-2.md)); work continues in [phase-3.md](phase-3.md).

Goal: prove the core design (feature IDs, slot storage, typed notifications, containment and opposite handling, async proxies) against the first recorded traces.

Gate: core design proven against the first recorded traces.

| Item | Status | Evidence |
| --- | --- | --- |
| Java harness records traces on Java EMF | Done | `java/sapwood-conformance-harness`, ADR 0002 |
| TypeScript harness replays scenarios against traces | Done | `packages/core/test/conformance` |
| Ecore bootstrap, `EClass.eClass() === EClass` | Done | `bootstrap/ecore-package` (the full package, nothing excluded) |
| Feature IDs, including multiple inheritance | Done | `bootstrap/*-feature-ids` |
| Slot storage, `eIsSet` and unsettable features | Done | `unsettable/*`, ADR 0003 |
| `EList` with unique, move, batch and index rules | Done | `lists/*` |
| Containment and opposites, with notification order | Done | `containment/*`, `opposites/*` |
| Containment cycles | Done | Rejected, as the spec requires; Java EMF allows them (accepted deviation D1) |
| Resources: contents, membership, path fragments | Done | `resources/*` |
| Async proxies: explicit resolve step, synchronous reads | Done | `proxies/*`, `packages/core/test/proxies.test.ts`, ADR 0004 |
| Cross-resource containment | Done | Follows Java EMF, including containment proxies (`resources/*`, `proxies/containment-proxy*`) |
| Generic types and annotations in the bootstrap | Done | `bootstrap/ecore-package` |
| `eType` and `eGenericType` stay in step | Done | `generics/etype-sets-generic-type`, `generics/generic-type-sets-etype` |
| Super types and exceptions stay in step with their generic lists | Done | `generics/super-types`, `generics/super-types-batch`, `generics/exceptions` |
| Edge cases left open by the rows above | Done | `proxies/containment-proxy-remove`, `proxies/resolve-all-nested`, `generics/type-parameter-bounds`, `generics/super-types-edges`, `generics/proxy-types`, `generics/shared-type-parameter`, `generics/raw-type-by-holder`, `generics/raw-type-in-type-lists`, `resources/metamodel-fragments` |

All scenarios pass: 65 scenarios, all recorded on Java EMF 2.44.0.
