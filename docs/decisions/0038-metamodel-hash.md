# 0038. The metamodel hash

## Context

The specification has `open` carry the client's metamodel nsURI and hash, and says "a different hash for the same nsURI is an error: one side holds an unpublished or altered metamodel". It doesn't say how the hash is computed. The evolution manifest that Cambium's build will export also lists a hash per version, but its format isn't agreed yet.

The hash has to come out the same from Sapwood for Java and Sapwood for TypeScript, for the same metamodel. It shouldn't depend on how the `.ecore` file is formatted or where it's stored. And neither side should need an XMI writer just to compute it.

## Decision

- A metamodel's hash is `sha256:` followed by the lowercase hex SHA-256 of its canonical form in UTF-8.
- The canonical form is the conformance suite's canonical tree (conformance/README.md), written as compact JSON:
  - Each object is `{"$id":fragment,"eClass":classURI,feature:value,…}`, with the features that are neither derived nor transient and are set, in the order its class lists them. Contained objects nest.
  - Fragments are EMF's name-based fragments for Ecore objects.
  - A reference to an object in the same package is `{"$ref":fragment}`. A reference into another package is `{"$ref":"nsURI#fragment"}`, using that package's namespace URI, wherever its file is. A proxy is written as its proxy URI. For Ecore's data types that is the same text as the resolved reference.
  - Strings, booleans and `int`, `short` and `byte` values are JSON values. Any other value is written as its data type's literal.
  - Strings escape only `"`, `\` and control characters (`\u00xx`, lowercase hex). There is no whitespace.
- Both runtimes compute it: `metamodelHash` and `canonicalMetamodel` in `@emf-sapwood/core`, and `MetamodelHash` in Sapwood for Java. The `protocol/metamodel-hash*` scenarios record Java's hash for nine packages and check that Sapwood for TypeScript gives the same:
  - a plain package, and Ecore itself;
  - a package with subpackages, and each subpackage;
  - operations and generic types;
  - annotations and feature maps;
  - enums and default values;
  - Cambium's Library 2.4.0, which refers to Person in another file, and Person.
- `open` takes an optional `hash`. When it's given, the server compares it with the hash of the package it has registered at the client's `nsURI`, and answers a mismatch with an `error` naming its own hash. A `hash` without an `nsURI` is an error. `GET /resource` takes `&hash=` the same way.
- `@emf-sapwood/sync` sends the hash with every `open` that names an `nsURI`: the hash given in `OpenOptions.hash` (for example one a generated package records), or else the hash of the package registered at that nsURI, worked out once per package.

## Consequences

- Any change to a metamodel's content changes its hash, annotations and documentation included. Formatting and file location don't.
- A proxy to another file that hasn't been resolved is hashed by its proxy URI, which depends on where the file is. Metamodels that refer to each other across files should be resolved, or registered by nsURI, before they're hashed.
- Cambium's manifest can use the same hash, so a generated package can record it. That's part of agreeing the manifest format with Cambium.
- Hashing walks the whole package. Both sides cache the hash per package, because a registered package doesn't change.
