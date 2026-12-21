# Packages

Sapwood for TypeScript is twelve npm packages under the `@emf-sapwood` scope, released together at one version. The core has no runtime dependencies; every add-on depends on the core, never the reverse.

| Package | What it holds | Depends on |
|---|---|---|
| [`@emf-sapwood/core`](./core) | Ecore, `EObject`, lists, notifications and adapters, resources and URIs, emfjson, the package registry and version detection | nothing |
| [`@emf-sapwood/xmi`](./xmi) | XMI reading and writing, byte for byte as Java EMF writes it | core |
| [`@emf-sapwood/change`](./change) | Change recording, `ChangeDescription`, and the Sapwood Protocol's change format | core |
| [`@emf-sapwood/storage`](./storage) | URI handlers for http(s), the Origin Private File System, IndexedDB and local files | core |
| [`@emf-sapwood/validation`](./validation) | Validating a model against its metamodel's constraints | core |
| [`@emf-sapwood/signals`](./signals) | One change signal per object and feature, and snapshots on demand, for UIs | core |
| [`@emf-sapwood/edit`](./edit) | Commands, the command stack with undo and redo, the editing domain | core, change |
| [`@emf-sapwood/jsonforms`](./jsonforms) | The JSON Schema, UI schema and data JSON Forms renders, with form changes applied as one undoable command | core, edit |
| [`@emf-sapwood/modelhub`](./modelhub) | A model service for EMF Cloud's Model Hub, for Theia and VS Code extensions | core, validation; Model Hub 1.0 as a peer |
| [`@emf-sapwood/codegen`](./codegen) | Typed classes from `.ecore`, `.genmodel` and Cambium evolution manifests; a CLI and a build plugin | core, xmi |
| [`@emf-sapwood/sync`](./sync) | A Sapwood Protocol client: shared editing, offline replay, a local cache, upgrades | core, change, edit |
| [`@emf-sapwood/react`](./react) | React hooks that follow model objects | core, signals; React as a peer |

Each package page is the package's own README. The [API reference](/reference/api/) lists every exported type and function.
