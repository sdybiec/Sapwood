# 0036. Upgrades through Cambium on the reference server

## Context

The specification has the server upgrade documents made with an older metamodel version through Cambium, with three messages (`upgrade-required`, `upgrade`, `upgraded`) and a version handshake on `open`. Cambium's `evolutionbuilder` and `emodel` are published on Maven Central (2.1.1). The Library lineage Cambium tests itself with lives in its test sources, which are not published. The user chose a small lineage written for Sapwood's scenarios over publishing Cambium's test fixtures (December 2026).

## Decision

- **Dependency:** `sapwood-java` depends on `com.humanfactor.emf:com.humanfactor.emf.emodel.evolutionbuilder` 2.1.1. It brings `emodel` and, through it, Eclipse platform and codegen jars the server doesn't call; they are left in rather than excluded, since Cambium may load them.
- **`Evolution`** (in `dev.sapwood.protocol`) wraps one lineage: the versions' `.ecore` files in Cambium's model directory layout (`model/<host>/<packageId>/<version>/<file>.ecore`, nsURI `http://<host>/<packageId>/<version>`) and one Cambium `CopierMigrator` per step. Migrators extend `Evolution.Migrator`, which copies by name and can declare feature and class renames. Each step's result goes in an XMI resource, so no resource factory has to be registered for each version.
- **IDs survive:** the upgrade runs on a copy of the model in an XMI resource holding the Sapwood IDs; Cambium carries XMI IDs across each step, and the upgraded objects get them back in the emfjson resource.
- **The report** lists the steps run (from and to nsURIs) and the problems Cambium's copiers recorded (`error` or `warning`, with Cambium's message).
- **Messages** (WebSocket, and `POST /upgrade` over HTTP):
  - `upgrade` carries `uri`, an optional `target` nsURI (default: the newest version) and an optional `document`. With a `document`, the server upgrades it and keeps nothing. Without one, it upgrades the resource it holds at `uri`.
  - `upgraded` carries `uri`, `nsURI`, the upgraded `document`, the `report`, and the new `version` when the server holds the resource.
  - Upgrading a held resource gives it a new version and drops the changes before it, so a client at an older version gets a snapshot. Every other client with the resource open is sent `upgrade-required` and unsubscribed; the client that asked is subscribed.
  - `open` with an nsURI older than the held document's, in the same lineage, gets `upgrade-required` with the document's nsURI. With a newer nsURI, it gets an `error` that says to send `upgrade`: the server doesn't upgrade a document as a side effect of an open.
  - An unknown target, a target that isn't newer, an empty document, or roots at different versions are errors.
- **Test lineage:** Shelf 1.0.0, 1.1.0 and 2.0.0 in `conformance/metamodels/evolution`. The first step adds a feature (`Item.pages`), the second renames one (`Item.title` to `label`). Its migrators are in the reference server's test sources (`ShelfEvolution`), and the server loads a lineage with `--evolution <class> <model directory>`.

## Consequences

- **The sync client** (`@emf-sapwood/sync`):
  - `open` rejects with `UpgradeRequired` (kind `VersionMismatch`, with the newer nsURI) when the server answers `upgrade-required`, and with the server's message when it answers an `error`. Error replies to `open` and `upgrade` carry the resource's `uri` for this.
  - When another client upgrades an open resource, `onUpgradeRequired` hears it. A change on its way is lost with the subscription and stays first in the queue. If the resource set has the new version's package, the client opens the resource again at it and re-executes the pending commands on the new model, as in a rebase; otherwise it stops following the resource.
  - `upgrade(uri)` upgrades the server's document and follows it; `upgradeDocument(document)` gives an upgraded copy. Both give the report.
- Upgrades are end-to-end scenarios (`conformance/end-to-end/upgrade-*`), besides the server's JUnit tests and the sync package's own tests. The scenario runner finds a command's objects again by their IDs, which an upgrade keeps, so a pending command re-executed on the upgraded document applies to the same objects.
- The metamodel hash on `open` isn't checked yet.
- Cross-document references and Tessera partitions aren't exercised: the Shelf lineage has neither.
- One lineage per root package; a document whose roots use different versions is refused.
