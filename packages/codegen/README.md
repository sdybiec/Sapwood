# @sapwood/codegen

Typed TypeScript classes from Ecore models, for **Sapwood for TypeScript**. One model. Every platform.

Status: phase 2 complete. Reading `.genmodel` files with Cambium's evolution manifest carries over to phase 3.

```bash
npx sapwood-codegen model/library.ecore src/generated
```

Or in a Vite or Rollup build, which generates the code when the build starts and again when the `.ecore` file changes:

```ts
// vite.config.ts
import { sapwoodCodegen } from "@sapwood/codegen";

export default {
  plugins: [sapwoodCodegen({ models: [{ ecore: "model/library.ecore", out: "src/generated" }] })],
};
```

```ts
import { LibraryFactory, LibraryPackage } from "./generated/index.js";

const book = LibraryFactory.createBook();
book.title = "Dune";                       // the same notification as eSet
book.eGet(LibraryPackage.BOOK__TITLE);     // string | null: typed by feature ID, as Java EMF numbers them
```

For each package the generator writes:

- a package module that builds the metamodel from embedded emfjson and registers it on import,
- a factory, which also makes `create` and every reader build the generated classes,
- one interface and one class per `EClass`, with typed getters and setters over `eGet` and `eSet`,
- one frozen object of literals per `EEnum`, and an `index.ts`,
- for a class with operations or derived features, a `<Class>.body.ts` file of stub functions for their bodies. The generator writes it once and never overwrites it: replace the stubs with your code.

Generated and dynamic objects share a resource and a change stream: the generated classes subclass the reflective core and store nothing of their own. Design notes are in `docs/decisions/0025-code-generator.md`.

A nested package's files go in a folder of its name, and the root's index exports it as a namespace, such as `inner.deep`.

Not yet supported: `.genmodel` files and Cambium's evolution manifest.
