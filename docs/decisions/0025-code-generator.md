# 0025 · The TypeScript code generator

Date: 2026-12-12 · Status: accepted

## Context

The specification asks for optional generated TypeScript classes built on the reflective core (Generated TypeScript API). Generated and dynamic objects must interoperate in one resource and one change stream, and the generator must run on Node.js without Java or Eclipse. Java EMF's generated code is not a source here; the output is designed from the specification and checked by running the conformance suite on it.

## Decision

- **Package** `@sapwood/codegen`, with `generate(pkg)` (files in memory), `generateFromEcore(path, outDir)` and a `sapwood-codegen` CLI. It reads `.ecore` through `@sapwood/xmi`.
- **Package module**: the metamodel is embedded as an emfjson object literal and loaded with `loadEmfJson` on import. References to other packages, such as Ecore's data types, arrive as proxies; the module looks them up in the global registry before registering the package, so defaults and conversions are those of the real types.
- **Constants**: `<Prefix>Package` holds the classes and enums and one `CLASS__FEATURE` number per feature, in `eAllStructuralFeatures` order, as the specification requires. `<Prefix>Features` holds the feature objects.
- **Classes**: one interface and one `XImpl` per `EClass`. The first supertype in the package is the base class, else `BasicEObject`. Features from other supertypes get their own accessors, so a class has accessors for every feature it inherits. Accessors delegate to `eGet` and `eSet`, so they send the same notifications. Many-valued features are read-only `EList`s.
- **Instances**: a new core function, `setInstanceConstructor(eClass, ctor)`, makes `create`, and with it every reader and the change model, build the generated class. The factory module calls it on import.
- **Typed reflective calls**: the core's `eGet`, `eSet`, `eIsSet` and `eUnset` take a feature's ID as well as the feature or its name (`FeatureRef`); an ID the class does not have is `IllegalArgument`. Each generated interface and class declares `eGet` overloads by ID for every feature of the class, inherited ones included, so `book.eGet(LibraryPackage.BOOK__TITLE)` is `string | null`, and `eSet` overloads for single-valued changeable features. A last, untyped overload keeps names, feature objects and other IDs working and keeps the class compatible with `BasicEObject`; because of it, a value of the wrong type given to `eSet` is not a compile error, only a runtime one.
- **Names that every object already has** (anything on `BasicEObject`'s prototype chain) get no accessor; a comment says to use `eGet` and `eSet`.
- **Types**: by instance class name. Java primitives map to non-null `number`, `boolean` and `string` (`long` to `bigint`); boxed types, strings, dates, byte arrays and big numbers are nullable; enums give `EEnumLiteral`; references give the generated interface, or `EObject` outside the package.

## Consequences

- The 77 scenarios of the library metamodel run on the generated classes as well as on dynamic objects (`packages/codegen/test/conformance.test.ts`); the conformance harness now takes a given package per metamodel.
- A golden copy of the generated library code is checked in and compared on every test run; `SAPWOOD_REGENERATE=1` rewrites it.
- Not yet done: `.genmodel` input, subpackages (the generator refuses them), stub files for operations and derived features, and build-tool plugins.
