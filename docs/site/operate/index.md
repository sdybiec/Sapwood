# Operating Sapwood

These pages are for the people who run what applications built on Sapwood depend on:

- **[Publishing models](./publishing-models):** teams that own a metamodel and evolve it with Cambium. Their build writes an evolution manifest, and from it an npm package of typed classes for every version of the model.
- **[Running a server](./running-a-server):** people who run a server that speaks the [Sapwood Protocol](/reference/protocol), such as Sapwood for Java's reference server, for shared editing, upgrades and storage.

Maintainers of Sapwood itself will find releases and the conformance suite under [Maintain](/maintain/).

## What runs where

| Concern | Where it runs |
|---|---|
| Loading, editing, saving, validating models | In the application, with Sapwood for TypeScript |
| Shared editing, conflict checks, versions | On the server, through the Sapwood Protocol |
| Migrating documents to a newer metamodel version | On the server, with Cambium; never in the TypeScript runtime |
| Typed classes for a metamodel | At build time, with `@emf-sapwood/codegen` |
