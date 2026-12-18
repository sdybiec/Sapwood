# 0043. Reading `.genmodel` files in the code generator

## Context

The specification lets the generator take an optional `.genmodel` beside the `.ecore`. Reading one needs the GenModel metamodel, which joined the clean-room rules' allowed sources (ADR 0001, amended December 2026). Most of a genmodel's settings are about Java: directories, plug-in IDs, Java packages, the editor and tests. Few have a meaning for TypeScript.

## Decision

- **The metamodel:** `conformance/metamodels/genmodel.ecore` is `model/GenModel.ecore` from EMF's `org.eclipse.emf.codegen.ecore` 2.43.0 jar (EPL-2.0), with its references to Ecore written by Ecore's namespace URI instead of the relative path `../../org.eclipse.emf.ecore/model/Ecore.ecore` (which names a file of the Eclipse workspace), then saved again by Java EMF. `@emf-sapwood/codegen` embeds it as emfjson (`src/genmodel-metamodel.ts`); a test checks that the embedded copy is still the conformance file.
- **Conformance:** `xmi/round-trip-genmodel` reads a `.genmodel` file in the form EMF's tools write it (references into the `.ecore` as attributes) with that metamodel on Java EMF, and records the tree and the document Java EMF's XMI resource writes for it. Sapwood's XMI reader and writer match it.
- **Input:** `readGenModel(path)` reads the genmodel, then the `.ecore` files its packages name, relative to it, and resolves every reference into them. `generateFromGenModel(path, outDir)`, or `sapwood-codegen <file>.genmodel <out>`, generates each top-level package with the settings below. Options given to it win over the genmodel's.
- **Settings used:**
  - **`GenModel.copyrightText`**: put, as line comments, at the top of every generated file.
  - **`GenPackage.prefix`**: names the package's constants objects and factory (`LibPackage`, `LibFeatures`, `LibOperations`, `LibFactory`), for nested packages too. A prefix that is not an identifier is refused.
  - **`GenFeature.property`**: `Editable` as before; `Readonly` gives a getter only (and a `readonly` member); `None` gives no accessor. `eGet` and `eSet` still work for both, as in Java EMF, where the property only shapes the generated API.
- These are new `GenerateOptions` (`copyright`, `prefixes`, `featureProperties`), so they can be given without a genmodel too.

## Consequences

- A project with a `.genmodel` gets TypeScript names that match its Java names' prefix, and the same read-only API.
- Every other genmodel setting is ignored: those for Java code layout, the editor, tests, and the GenModel options that change Java EMF's generated behavior (such as `suppressNotification` or `rootExtendsClass`). Data types' instance types come from the `.ecore` (`instanceClassName`), not from the genmodel.
- A genmodel with several top-level packages has each generated into a folder of its name. Other genmodels named in `usedGenPackages` are not read, so their prefixes do not apply. Only a genmodel with one package is covered by tests so far.
- The generated file names (`<name>-package.ts`) keep the package's name, not the prefix.
