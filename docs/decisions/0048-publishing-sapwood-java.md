# 0048. Publishing Sapwood for Java to Maven Central

Status: accepted (December 2026). How a release starts, and where its version comes from, changed with ADR 0071.

## Context

Cambium's `emodel:write-manifest` goal (ADR 0042) calls Sapwood for Java's `EvolutionManifest` from a model project's
classpath, so a model project needs `sapwood-java` from a repository it can reach. Until now it was built only locally,
as `dev.sapwood:sapwood-java:0.0.0-SNAPSHOT`. Maven Central accepts a groupId only under a namespace its publisher has
verified; `dev.sapwood` would need DNS proof on `sapwood.dev`, while `com.humanfactor`, which Cambium, Tessera and
ModelForge publish under, is verified already.

## Decision

- **Coordinates:** `com.humanfactor.sapwood:sapwood-java`, with its parent `sapwood-java-parent`. Java packages stay
  `dev.sapwood.*`; only the Maven coordinates change. The reference server and the conformance harness move to the same
  groupId but are not published: they are test infrastructure.
- **First version:** 0.1.0, pre-1.0, since the protocol may still change before the phase 3 gate and Bindery's
  adoption.
- **Versioning:** one `revision` property for every module, `X.Y.Z-SNAPSHOT` between releases. A release takes its
  version from its tag, `sapwood-java-vX.Y.Z`, through `-Drevision`, and flatten-maven-plugin writes it into the
  published POMs, so no commit has to set and reset the version. The tag prefix keeps Java releases apart from the npm
  packages'.
- **Publishing:** the `central` profile in `java/pom.xml` attaches sources and javadoc jars, signs with GPG and uploads
  with central-publishing-maven-plugin; `.github/workflows/central-java.yml` runs it on a tag, after checking its
  secrets and that the version is not already published. A validated deployment waits in the Portal until someone
  clicks Publish, unless the run asks to publish at once. This follows Cambium's release workflow.

## Consequences

- A model project adds `com.humanfactor.sapwood:sapwood-java` to use Cambium's goal; Cambium's error message names
  these coordinates.
- Released versions are permanent. A wrong release is fixed by a new version, never by replacing one.
- `java/RELEASING.md` holds the one-time setup (four repository secrets) and the steps of a release.
- 0.1.0 was published on December 17, 2026, from the tag `sapwood-java-v0.1.0`. Checked from Central: both POMs at 0.1.0 with no `${revision}` left, the jar, sources, javadoc and signatures; Cambium's `emodel:write-manifest` goal on its generated Library example, with the published jar on the project's classpath, wrote the manifest for all ten model versions and their package files; and `sapwood-codegen` generated the npm package from that manifest, every hash checked.
