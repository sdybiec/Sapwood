# 0042. The evolution manifest's format (proposed)

Status: proposed, pending agreement with Cambium.

## Context

The specification (Sharing metamodels) says Cambium's build exports a plain evolution manifest for each metamodel family, listing its versions in order with each version's `.ecore`, nsURI and content hash, and that the TypeScript generator reads that manifest, not Cambium's `.evolution` model, to build an npm package per family. The exact format was left to be agreed. Sapwood needed a concrete draft to build and test its side against.

## Decision

A manifest is a JSON file:

```json
{
  "format": "cambium-evolution-manifest/1",
  "family": "Shelf",
  "versions": [
    {
      "version": "1.0.0",
      "nsURI": "http://sapwood.dev/Shelf/1.0.0",
      "ecore": "model/sapwood.dev/Shelf/1.0.0/shelf.ecore",
      "hash": "sha256:ba937af6…",
      "requires": []
    }
  ]
}
```

- **`format`** names the format and its major version; a reader refuses any other.
- **`family`** is the package ID, as in Cambium's model directory (`<host>/<family>/<version>/<file>.ecore`).
- **`versions`** are oldest first, by numeric version. Each names its `.ecore` file relative to the manifest, its nsURI and its content hash, the same hash the Sapwood Protocol's `open` carries (ADR 0038).
- **`requires`** lists, per version, the nsURIs of other families' packages it refers to (Ecore excluded). Cambium's Library 2.4.0, for example, requires Person 1.1.0.

Sapwood's side:

- **Writer:** `EvolutionManifest` in Sapwood for Java writes a family's manifest from a model directory, with the hash computed by `MetamodelHash`. It stands in for Cambium's export until Cambium has one.
- **Reader and generator:** `generateFamily(manifest, outDir)` in `@sapwood/codegen` (and `sapwood-codegen <manifest>.json <out>`) reads each version, checks its nsURI and hash against the manifest, and refuses a mismatch. It generates typed classes for the newest version only, plus `versions.ts`, which holds every version's nsURI, hash and metamodel as emfjson, and `registerOlderVersions(registry)`, which registers the older versions for version detection.
- **Fixture:** `conformance/metamodels/evolution/shelf.evolution.json` is written by the Java writer and committed. A Java test checks that the writer still produces it; the TypeScript generator reads it, so every hash in it is checked in both runtimes.

## Consequences

- Cambium needs only a JSON export; neither side depends on the other's internal model.
- The manifest is a draft: names and fields may change when Cambium agrees the format, which changes `format`'s version.
- A family whose versions require other families is refused by the generator for now: a reference into another family's file would be embedded as that file's path. How a family's package depends on another family's package (an npm dependency named in the manifest, for instance) is part of the format still to be agreed.
- `.genmodel` input is not part of this. Reading GenModel files needs the GenModel metamodel; it was added to the clean-room rules' allowed sources (December 2026), so `.genmodel` input can be built next.
