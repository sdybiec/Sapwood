# 0042. The evolution manifest's format

Status: accepted (December 2026). Agreed for Cambium, whose `emodel:write-manifest` goal writes it. Revised December 2026: the manifest is Cambium's evolution written out, one per model evolution.

## Context

The specification (Sharing metamodels) says Cambium's model evolution is the single source of truth, that Cambium's build exports a plain evolution manifest, and that the TypeScript generator reads that manifest, not Cambium's `.evolution` model. The exact format was left to be agreed. Sapwood needed a concrete draft to build and test its side against.

The first draft described one metamodel lineage, a "family", and its writer found the versions by scanning a model directory and worked out the packages each version refers to from the `.ecore` files. That made the scan a second source of truth beside Cambium's evolution. In Cambium, a model version is an `EModel`: its root package's version and the dependent packages declared for it (`dependentEPackages`, the root first). Which dependent packages a version holds, and at which of their own versions, is declared per version; a scan cannot derive it. Cambium's Library 2.4.0, for example, holds Person 1.1.0, and Library 2.3.0 holds Person 1.1.1.

## Decision

The manifest is one `EModelEvolution` written out, and it becomes one npm package. It is a JSON file:

```json
{
  "format": "cambium-evolution-manifest/1",
  "name": "Library",
  "models": [
    {
      "version": "2.4.0",
      "resource": { "extension": "xmi", "contentType": "http://www.humanfactor.com/Library/2.4.0" },
      "packages": [
        { "packageId": "Library", "version": "2.4.0", "nsURI": "http://www.humanfactor.com/Library/2.4.0",
          "ecore": "Library/2.4.0/library.ecore", "hash": "sha256:9a422d4e…" },
        { "packageId": "Person", "version": "1.1.0", "nsURI": "http://www.humanfactor.com/Person/1.1.0",
          "ecore": "Person/1.1.0/person.ecore", "hash": "sha256:10915811…" }
      ]
    }
  ]
}
```

- **`format`** names the format and its major version; a reader refuses any other.
- **`name`** is the evolution's name, or its root package's ID when it has none.
- **`models`** are the evolution's model versions, oldest first. Each lists the packages Cambium's `EModel` holds, in its order: the root package first, then its dependent packages.
- **Each package** has its Cambium package ID, its own version, its nsURI, its `.ecore` file relative to the manifest (or, for a generated package, its `.genmodel` in place of it), and its content hash, the same hash the Sapwood Protocol's `open` carries (ADR 0038). A generated package's hash is that of the `.ecore` its `.genmodel` names.
- **`resource`**, where Cambium's model version has a resource descriptor, gives its documents' file extension and content type.

Sapwood's side:

- **Writer:** `EvolutionManifest.of(EModelEvolution, dir)` in Sapwood for Java writes what Cambium's evolution says and works nothing out anew. It checks the declaration against the files: a package that refers to a package its model version does not hold, other than Ecore, is refused, as is a generated package, whose `.ecore` file the manifest cannot name. Its command line takes the same evolution class as the reference server's `--evolution`. It stands in for Cambium's own export until Cambium has one.
- **Declaring dependent packages:** `Evolution.fromModelDirectory` builds an evolution from a model directory with dependent packages declared per version, as a Cambium evolution builder's `buildEModels()` does; `Evolution.of` takes an evolution Cambium built some other way.
- **Reader and generator:** `generateEvolution(manifest, outDir)` in `@emf-sapwood/codegen` (and `sapwood-codegen <manifest>.json <out>`) reads every package, resolves the references between them, checks each nsURI and hash, and refuses a mismatch. It generates typed classes for the newest model version: its root package at the top and each dependent package in a folder of its name, with features typed by the dependent packages' classes. The root package's module imports its dependent packages' modules, so that they are registered first, and its embedded metamodel names them by namespace URI. `versions.ts` holds every package of every model version once, as emfjson with its nsURI and hash, the model versions with their packages, and `registerOlderVersions(registry)`, which registers the older ones, dependent packages before their root.
- **Fixtures:** `conformance/metamodels/evolution/shelf.evolution.json` (the Shelf evolution the reference server runs) and `conformance/metamodels/cambium/library.evolution.json` (Library 2.4.0 with Person 1.1.0) are written by the Java writer and committed. Java tests check that the writer still produces them; the TypeScript generator reads them, so every hash in them is checked in both runtimes.

## Settled for the format to be agreed with Cambium (December 2026)

- **Writer and staleness:** the manifest is derived from the `.evolution`, so nobody keeps it by hand. Cambium's build writes it, as a goal of its Maven plugin (`emodel:write-manifest`) run on every build of a model project. The goal calls Sapwood for Java's `EvolutionManifest`, found on the model project's classpath, so the format and the hash have one implementation and Cambium has no dependency on Sapwood; the model project depends on `com.humanfactor.sapwood:sapwood-java`. A copy committed anywhere, such as Sapwood's fixtures, is checked by a test that writes it again. The reader's hash check refuses a manifest that no longer matches its files.
- **Publishing:** the manifest goes inside the model project's published artifact, next to the `.ecore` and `.genmodel` files it names, with paths relative to it. A consumer generates from the published artifact.
- **Files from other jars are copied in** (decided December 2026). Cambium reads packages from jars (`archive:`) and bundles (`platform:/plugin`), not only from files on disk. The writer copies each such file, and the `.ecore` files a `.genmodel` names, to its path inside its jar or bundle under the manifest's folder, so Cambium's `model/<host>/<Model>/<version>/` layout and the relative references between files are kept. A `platform:/plugin` bundle that nothing maps is found from the jar or folder its generated package class was loaded from. Two different files that would land on the same path are refused. Run on Cambium's generated Library example, every version's files are copied and the generated TypeScript package typechecks.
- **One `.genmodel` can hold several packages.** Cambium's Library 2.3.0 bundle keeps Library and Person 1.1.1 in one `.genmodel`; both entries name it, and the generator reads each by its nsURI (`conformance/metamodels/cambium-shared`).
- **Generated packages:** a package Cambium knows by its `.genmodel` is listed with its `.genmodel` path. The TypeScript generator finds the `.ecore` through it, and takes its prefixes, copyright text and feature settings (ADR 0043).
- **Hash:** Cambium's plugin uses Sapwood for Java's `MetamodelHash`. Sapwood owns the hash's definition (ADR 0038), checked across both runtimes by conformance scenarios.
- **Resource descriptors:** each model version carries its file extension and content type, so the generated npm package can register itself for its documents. Migrators and load options stay out: the TypeScript runtime never migrates.
- **Order:** a model evolution is one line of versions, by version number. The writer refuses an evolution whose migrators do not link its versions oldest to newest in that order.
- **npm package name:** not in the manifest. The project that generates the TypeScript names its package.
- **Shared packages:** a dependent package stays generated into each evolution's npm package that holds it. A package is frozen at its version, so the copies are identical, and whichever is imported first registers it.

Sapwood's side of these is built: the Java writer lists a generated package by its `.genmodel` (computing the hash from the `.ecore` it names), writes each model version's resource descriptor, and checks the order; the TypeScript generator reads `.genmodel` entries into one resource set with the other files (so a `.genmodel` that also holds a dependent package, as Cambium's Library holds Person, shares it), generates each package with its own `.genmodel`'s prefix and feature settings and the root's copyright text, and writes `registerDocuments(format, registry)` in `versions.ts`, which registers a format the application gives for every model version's extension and content type. The fixture `conformance/metamodels/cambium/library-generated.evolution.json` is Library 2.4.0 as Cambium declares it, with Cambium's own `.genmodel` files. Cambium's side is built too: `emodel:write-manifest` (Cambium PR 57, December 2026), bound to `process-classes`, writes `<model>.evolution.json` into the build output, so it ships in the model's jar. It forks a JVM over the project's runtime and compile classpaths, because Cambium's standalone project scan reads `java.class.path` and reading a `.genmodel` needs the `provided` Eclipse runtime. A model project can use it once `sapwood-java` is published to Maven Central.

## Consequences

- There is one source of truth: Cambium's evolution. The manifest only carries it to a reader that has no Cambium.
- One npm package per model evolution: a dependent package is generated with the root package that holds it. A package two evolutions both hold is generated in each, once per npm package, and registered by whichever is imported first.
- A class may extend a class of another of the model's packages (ADR 0044).
- The manifest is a draft: names and fields may change when Cambium agrees the format, which changes `format`'s version.
