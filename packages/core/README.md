<img src="https://raw.githubusercontent.com/sdybiec/Sapwood/main/docs/brand/svg/sapwood-lockup.svg" alt="Sapwood" height="56">

# @emf-sapwood/core

**One model. Every platform.**

Sapwood for TypeScript: a clean-room implementation of Ecore for browsers, Node.js, web workers and JavaScript mobile shells. Load `.ecore` metamodels at runtime, create and edit models with EMF's semantics, and exchange them with Java EMF without loss.

> **Status:** the core runtime passed its phase 1 gate, interchange its phase 2 gate, and editing and the reference server their phase 3 gate in December 2026; phase 4 (add-ons and release) is in progress. Not ready for use; the API will change.

## What's in the core

- Reflective Ecore: the Ecore metamodel built from itself, dynamic objects, feature IDs
- EMF semantics for containment, opposite references, multiplicity, uniqueness, unsettable features and feature maps, for groups and for mixed content
- Typed notifications and adapters
- Resources, resource sets, URIs and asynchronous proxy resolution
- emfjson reading and writing

No runtime dependencies. XMI, change recording, editing, sync and UI bindings come as separate `@emf-sapwood/*` add-ons.

## Install

```bash
npm install @emf-sapwood/core
```

## Compatibility

Behavior is defined by the Sapwood conformance suite, whose expected results are recorded on Java EMF. Each release states which conformance level it passes.

## Links

- Specification: [docs/spec/sapwood-spec.md](https://github.com/sdybiec/Sapwood/blob/main/docs/spec/sapwood-spec.md)
- Repository: [github.com/sdybiec/Sapwood](https://github.com/sdybiec/Sapwood)

Licensed under the Eclipse Public License 2.0.
