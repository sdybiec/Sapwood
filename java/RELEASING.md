# Releasing Sapwood for Java

`com.humanfactor.sapwood:sapwood-java` and its parent POM, `sapwood-java-parent`, are published to Maven Central
through the Central Portal (<https://central.sonatype.com>). The reference server and the conformance harness are not
published. Central versions are **permanent**: a published version can never be changed or deleted.

**Merging a pull request that sets a release version publishes it.** The version is one value for every module, the
`revision` property in `java/pom.xml`. Between releases it is the next version with `-SNAPSHOT`, which is never
published. The workflow **Publish Sapwood for Java to Maven Central** (`.github/workflows/central-java.yml`) runs on
every push to `main` and releases the revision if it has no `-SNAPSHOT` and no tag yet. See
[ADR 0070](../docs/decisions/0070-publish-on-merge.md).

## One-time setup

1. **Namespace.** The groupId is under `com.humanfactor`, the namespace Cambium, Tessera and ModelForge already publish
   under, so it is verified. On a Portal account that does not have it, add it under Publishing → Namespaces and verify
   it with the DNS TXT record the Portal shows, on `humanfactor.com`.
2. **Four repository secrets** in this repository (Settings → Secrets and variables → Actions). Secrets are per
   repository, so Cambium's are not visible here, but the same token and key can be used:
   - `CENTRAL_TOKEN_USERNAME` and `CENTRAL_TOKEN_PASSWORD`: a Portal user token (Account → Generate User Token), not
     the Portal login;
   - `GPG_PRIVATE_KEY`: the ASCII-armored private signing key, whose public half is on a keyserver Central reads;
   - `GPG_PASSPHRASE`: its passphrase.

The workflow checks all four first and names any that are missing.

## Each release

1. **Open the release pull request:** set `revision` in `java/pom.xml` to `X.Y.Z`, without `-SNAPSHOT`, and give the
   version its section in [`CHANGELOG.md`](CHANGELOG.md), dated, as in `## 0.2.0 (2027-01-31)`. CI fails if the
   section is missing, undated or empty, and says that merging will publish.
2. **Merge it.** This is the step that can't be undone. The workflow checks the four secrets, tests Sapwood for Java,
   tags the merge commit `sapwood-java-vX.Y.Z`, publishes (there is no **Publish** to click in the Central Portal),
   creates the GitHub release from the changelog, and waits until the artifacts are on `repo1.maven.org`, which can
   take about 30 minutes.
3. **Back to development:** set `revision` to the next version with `-SNAPSHOT`, in the next pull request.

**If a run stops partway:** before the tag, nothing was published, and merging a fix runs the release again. After the
tag, the version belongs to the tagged commit: fix what stopped it, then use **Re-run failed jobs**, or run the workflow
from the Actions tab on the tag. Whatever is already done is skipped.

**Check the bundle without uploading**, with your own key, in `java/`:

```sh
MAVEN_GPG_PASSPHRASE=… mvn -Pcentral -pl sapwood-java -am -DskipTests -Drevision=X.Y.Z -DskipUpload=true deploy
```

It writes `target/central-publishing/central-bundle.zip`: the two POMs and `sapwood-java`'s jar, sources and javadoc
jars, each signed (`.asc`) and checksummed.
