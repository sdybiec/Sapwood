# @sapwood/codegen

Typed TypeScript classes from Ecore models, for **Sapwood for TypeScript**. One model. Every platform.

Status: phase 2, in progress.

```bash
npx sapwood-codegen model/library.ecore src/generated
```

```ts
import { LibraryFactory, LibraryPackage } from "./generated/index.js";

const book = LibraryFactory.createBook();
book.title = "Dune";                       // the same notification as eSet
book.eGet(LibraryPackage.BOOK__TITLE);     // feature IDs, as Java EMF assigns them
```

For each package the generator writes:

- a package module that builds the metamodel from embedded emfjson and registers it on import,
- a factory, which also makes `create` and every reader build the generated classes,
- one interface and one class per `EClass`, with typed getters and setters over `eGet` and `eSet`,
- one frozen object of literals per `EEnum`, and an `index.ts`.

Generated and dynamic objects share a resource and a change stream: the generated classes subclass the reflective core and store nothing of their own. Design notes are in `docs/decisions/0025-code-generator.md`.

Not yet supported: `.genmodel` files, subpackages, stubs for operations and derived features, typed `eGet` overloads, and build-tool plugins.
