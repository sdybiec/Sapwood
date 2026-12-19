# @emf-sapwood/codegen

Typed TypeScript classes from Ecore models, for **Sapwood for TypeScript**. One model. Every platform.

Status: phase 3. Reads `.ecore` files, `.genmodel` files (ADR 0043) and Cambium's evolution manifest (ADR 0042), which Cambium's `emodel:write-manifest` goal writes, one npm package per model evolution.

```bash
npx sapwood-codegen model/library.ecore src/generated
```

Or in a Vite or Rollup build, which generates the code when the build starts and again when the `.ecore` file changes:

```ts
// vite.config.ts
import { sapwoodCodegen } from "@emf-sapwood/codegen";

export default {
  plugins: [sapwoodCodegen({ models: [{ ecore: "model/library.ecore", out: "src/generated" }] })],
};
```

```ts
import { LibraryFactory, LibraryPackage } from "./generated/index.js";

const book = LibraryFactory.createBook();
book.title = "Dune";                       // the same notification as eSet
book.eGet(LibraryPackage.BOOK__TITLE);     // string | null: typed by feature ID, as Java EMF numbers them in the object's class
```

For each package the generator writes:

- a package module that builds the metamodel from embedded emfjson and registers it on import,
- a factory, which also makes `create` and every reader build the generated classes,
- one interface and one class per `EClass`, with typed getters and setters over `eGet` and `eSet`,
- one frozen object of literals per `EEnum`, and an `index.ts`,
- for a class with operations or derived features, a `<Class>.body.ts` file of stub functions for their bodies. The generator writes it once and never overwrites it: replace the stubs with your code.

Generated and dynamic objects share a resource and a change stream: the generated classes subclass the reflective core and store nothing of their own. Design notes are in `docs/decisions/0025-code-generator.md`.

A nested package's files go in a folder of its name, and the root's index exports it as a namespace, such as `inner.deep`.

## A model evolution from its manifest

`generateEvolution(manifest, outDir)`, or `sapwood-codegen <name>.evolution.json <output folder>`, builds the one npm package of a Cambium model evolution from its evolution manifest (ADR 0042), which a model project's build writes with Cambium's `emodel:write-manifest` goal. Each package's `.ecore` file, or for a generated package its `.genmodel`, is read and checked against the manifest's nsURI and hash; a `.genmodel` gives its package's prefix, feature settings and copyright text. The output is the newest model version's classes: its root package's at the top, as for a single `.ecore` file, and each dependent package's in a folder of its name, which the root's index exports as a namespace, with features typed by its classes. `versions.ts` has every package of every model version, with its nsURI, hash and metamodel, the model versions with their packages, `registerOlderVersions(registry)` to register the older versions for version detection, `allowUpToNewestVersion(registry, { requireNewest })` to refuse documents newer than the newest version (and with `requireNewest`, older ones too; ADR 0066), and `registerDocuments(format, registry)` to register a format, such as `xmiFormat` from `@emf-sapwood/xmi`, for every model version's file extension and content type.

`generateModel(packages)` generates the packages of one model version, root first, without a manifest; `generateFromEcoreFiles(paths, outDir)` reads them from `.ecore` files that refer to each other.

A class may extend a class of another of the model's packages: its implementation extends that package's generated class (ADR 0044). A class that some class of the model mixes in, through a supertype other than the first, gets no `eGet` and `eSet` overloads typed by feature ID, because its feature IDs name other features in that class; use its feature objects (`…Features`) there.

## Input from a `.genmodel`

`generateFromGenModel(genmodel, outDir)`, or `sapwood-codegen <model>.genmodel <output folder>`, reads a genmodel and the `.ecore` files it names (ADR 0043). It uses three settings: the model's `copyrightText`, put at the top of every file; each package's `prefix`, which names its `Package`, `Features`, `Operations` and `Factory` constants; and each feature's `property`, where `Readonly` gives a getter only and `None` no accessor. The same can be given without a genmodel as the `copyright`, `prefixes` and `featureProperties` options.
