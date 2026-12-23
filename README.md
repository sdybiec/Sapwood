<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/svg/sapwood-lockup-dark.svg">
    <img src="docs/brand/svg/sapwood-lockup.svg" alt="Sapwood" height="64">
  </picture>
</h1>

**One model. Every platform.**

Sapwood makes EMF a cross-platform modeling architecture rather than a Java-specific runtime dependency. Ecore defines the model, a portable protocol defines changes, and Java and TypeScript provide interoperable implementations of the required semantics. That keeps most of EMF's value while opening it to browser-based, mobile and offline-first applications.

> **Status:** phase 4 (add-ons and release), in progress; the phase 3 gate (editing and the reference server) passed in December 2026. Sapwood for TypeScript is on [npm](https://www.npmjs.com/org/emf-sapwood) (`@emf-sapwood/core` and eleven add-ons; see [`CHANGELOG.md`](CHANGELOG.md)), and Sapwood for Java on [Maven Central](https://central.sonatype.com/artifact/com.humanfactor.sapwood/sapwood-java) (`com.humanfactor.sapwood:sapwood-java`; see [`java/CHANGELOG.md`](java/CHANGELOG.md)). The specification is in [`docs/spec/sapwood-spec.md`](docs/spec/sapwood-spec.md).

**Documentation:** [sdybiec.github.io/Sapwood](https://sdybiec.github.io/Sapwood/): guides, package pages, operating models and servers, and the API reference.

## The three layers

| Layer | Defined by | Role |
| --- | --- | --- |
| Model | Ecore metamodels, versioned with [Cambium](https://github.com/sdybiec/EMF-Model-Evolution) | What the data is. Unchanged from EMF. |
| Changes | The Sapwood Protocol | How models change, travel and merge between implementations. |
| Semantics | Sapwood for TypeScript (this repository's main product) and Sapwood for Java | The same required semantics, proven by one shared conformance suite. |

## Packages

Sapwood for TypeScript is a clean-room implementation of Ecore: a small core with no runtime dependencies, plus optional add-ons.

| Package | Contents | Runs on | Status |
| --- | --- | --- | --- |
| [`@emf-sapwood/core`](packages/core) | Ecore bootstrap, EObject, EList, notifications, resources, URIs, emfjson | Browser, Node.js, workers | Phase 1 complete |
| [`@emf-sapwood/xmi`](packages/xmi) | XMI reader and writer | Browser, Node.js | Phase 2 complete |
| [`@emf-sapwood/change`](packages/change) | Change recorder, undo and redo, Sapwood Protocol change format, transactions | Browser, Node.js | Phase 2 complete |
| [`@emf-sapwood/edit`](packages/edit) | Editing domain, commands, command stack | Browser, Node.js | Phase 3 complete |
| [`@emf-sapwood/validation`](packages/validation) | Validation: Java EMF's built-in checks and TypeScript constraints | Browser, Node.js, workers | Phase 3 complete |
| [`@emf-sapwood/storage`](packages/storage) | Storage handlers: `http(s)`, the Origin Private File System, IndexedDB, local files; Tessera stores | Browser, Node.js | Phase 4 |
| [`@emf-sapwood/sync`](packages/sync) | Sync client, local cache, pending queue | Browser, Node.js | Phase 3 complete; local cache in phase 4 |
| [`@emf-sapwood/signals`](packages/signals) | Reactive bindings: change signals per object and feature, batching at transaction commit | Browser, Node.js, workers | Phase 4 |
| [`@emf-sapwood/react`](packages/react) | React hooks: `useFeature`, `useEList`, `useEObject` | Browser | Phase 4 |
| [`@emf-sapwood/codegen`](packages/codegen) | Generator CLI: typed TypeScript classes from `.ecore` | Node.js | Phase 2 complete |
| [`@emf-sapwood/jsonforms`](packages/jsonforms) | JSON Forms: JSON Schema, UI schema and form data from the model; form edits as undoable commands | Browser | Phase 4 |
| [`@emf-sapwood/modelhub`](packages/modelhub) | EMF Cloud Model Hub adapter: Sapwood models as a Model Hub model service | Node.js, Theia | Phase 4 |

The Java side lives in [`java/`](java): Sapwood for Java (the protocol adapter over Java EMF) and the reference server that the conformance suite runs against. Sapwood for Java is on Maven Central (`com.humanfactor.sapwood:sapwood-java`); the reference server and the conformance harness are test infrastructure and are not published.

## Repository layout

```
packages/      TypeScript packages (npm workspaces)
java/          Sapwood for Java and the reference server (Maven)
conformance/   Scenarios, recorded traces and the harness contract
docs/spec/     The specification
docs/site/     The documentation site (VitePress)
docs/brand/    Logo kit and usage rules
```

## Building

Requires Node.js 22 or newer.

```bash
npm install
npm run build
npm test
```

## Working on Sapwood

Read [`CLAUDE.md`](CLAUDE.md) before contributing, especially the clean-room rules: no code may be ported or translated from Java EMF or from other Ecore implementations.

## The family

Sapwood belongs to the same family as Bindery (EMF persistence), Vellum (offline repository), Tessera (model partitioning) and Cambium (model evolution). In a tree, the cambium grows new sapwood each year.

## License

[Eclipse Public License 2.0](LICENSE), the same license as EMF.
