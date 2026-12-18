# Shelf: a metamodel lineage for upgrade tests

Three versions of one small package, laid out as Cambium's model directory expects (`model/<host>/<packageId>/<version>/shelf.ecore`). The reference server upgrades between them through Cambium (ADR 0036); the migrators are `ShelfEvolution` in the server's test sources.

| Version | nsURI | Change from the one before |
| --- | --- | --- |
| 1.0.0 | `http://sapwood.dev/Shelf/1.0.0` | `Shelf` (`name`, contained `items`), `Item` (`title`) |
| 1.1.0 | `http://sapwood.dev/Shelf/1.1.0` | `Item` gains `pages: EInt` |
| 2.0.0 | `http://sapwood.dev/Shelf/2.0.0` | `Item.title` is renamed `label` |

Published versions never change: a change to the lineage is a new version with a new migrator.

`shelf.evolution.json` is the evolution manifest (ADR 0042) of `ShelfEvolution`, the evolution the reference server runs, written by Sapwood for Java's `EvolutionManifest`. The server's `ShelfManifestTest` checks that the writer still produces it, and `@emf-sapwood/codegen` generates the evolution's npm package from it in `packages/codegen/test/generated/shelf`. To write it again, from `java/` after `mvn install -DskipTests`, run `EvolutionManifest dev.sapwood.server.ShelfEvolution ../conformance/metamodels/evolution ../conformance/metamodels/evolution/shelf.evolution.json` with the server's test classpath.
