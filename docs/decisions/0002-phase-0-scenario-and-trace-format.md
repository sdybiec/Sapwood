# 0002 — Phase 0 scenario and trace format

Status: accepted (December 2026)

## Context

Phase 0 must prove the core design against traces recorded on Java EMF. The spec sketches a scenario format built on emfjson fixtures and path fragments, but emfjson and XMI readers are phase 1 and 2 work, and path fragments change when lists are reordered, which makes traces hard to read and diff.

## Decision

- Scenarios build their own objects with `create` steps and give each a name. Steps, results, notifications and the final state refer to objects by those names, never by fragment.
- Each step records its own notifications, so a trace shows which operation caused which events and in what order.
- Exceptions are recorded as neutral error kinds, not Java class names, so each runtime maps its own errors.
- Metamodels are written as `.ecore` for Java. The harness also writes them in a small canonical JSON tree, which the TypeScript harness loads by creating Ecore objects reflectively. The same tree form records the Ecore package itself for the bootstrap comparison.
- The bootstrap comparison covers the whole Ecore package, including generic types, type parameters and annotations. An earlier version left those out.
- The TypeScript Ecore table is generated once from the recorded dump of Java EMF's Ecore package, which carries the same content as `Ecore.ecore`, and is then maintained as source. The bootstrap scenarios check it.
- Oracle: Java EMF `org.eclipse.emf.ecore` 2.44.0 with `org.eclipse.emf.ecore.xmi` 2.41.0, the latest releases on Maven Central in December 2026.

## Consequences

- Scenarios stay readable and need no fixture files, at the cost of a setup prefix of `create` steps.
- The canonical tree is a temporary format. When emfjson lands in phase 1, scenarios gain `load` and `save` steps and the tree is retired or kept only for the bootstrap dump.
- The dump shows how Java EMF stores a type: `eGenericType` is set only when the type has type arguments, and `eType` then reports as not set. The `generics/*` scenarios record how the two features follow each other when a metamodel is edited; the same question for `eSuperTypes` and `eExceptions` needs its own scenarios before phase 1's bootstrap gate.
