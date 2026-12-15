# 0044. Classes that extend classes of another package

## Context

A model of several packages, such as a Cambium model version with dependent packages (ADR 0042), can have a class whose supertype is in another of its packages. The generator refused such models: the generated package module only resolved feature types across packages, so a supertype in another package stayed a proxy and the class lacked the inherited features.

Generating them also showed a typing fault that one package could already have. A number given to `eGet` or `eSet` is a feature ID in the object's own class. A class mixed in through a supertype other than the first can number its features differently in the class that mixes it in: in the conformance metamodel `split/shop.ecore`, `Priced.price` has feature ID 0 in `Priced` but 1 in `Product`, whose feature 0 is `name`. An overload typed by `PRICED__PRICE` would type a `Product`'s `name` as a number.

## Decision

- **Conformance:** `codegen/supertypes-across-packages` records, on Java EMF, the feature IDs of classes that extend classes of another file, and a document of them. The core, the XMI reader and writer, and the generated classes match it.
- **Generated package module:** when a class of the package has a supertype in another package, `load()` resolves the supertype proxies through the registry, as it does feature types. The other package's module is imported first, so it is registered.
- **Implementation classes:** a class's generated base is its first supertype wherever that is in the model, so `ProductImpl` extends the other package's `NamedImpl`.
- **Typed overloads:** a class gets no `eGet` or `eSet` overloads typed by feature ID when some class of the model, which extends it, numbers its features differently. Its other overloads, its accessors and its feature objects (`…Features`) are unchanged, and the feature objects name the same feature in every class.
- **Input:** `readEcoreFiles(paths)` reads several `.ecore` files that refer to each other, root first, and `generateFromEcoreFiles(paths, outDir)` generates them as one model, without a manifest.

## Consequences

- Cambium model versions whose classes extend a dependent package's classes can be generated.
- The rule for typed overloads sees only the model being generated. A class of another model that mixes a generated class in can still number its features differently; the feature objects stay correct there.
