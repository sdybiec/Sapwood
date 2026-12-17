# Releasing Sapwood for Java

`com.humanfactor.sapwood:sapwood-java` and its parent POM, `sapwood-java-parent`, are published to Maven Central
through the Central Portal (<https://central.sonatype.com>). The reference server and the conformance harness are not
published. Central versions are **permanent**: a published version can never be changed or deleted.

The version is one value for every module, the `revision` property in `java/pom.xml`. Between releases it is the next
version with `-SNAPSHOT` (`0.1.0-SNAPSHOT`). A release takes its version from its tag instead, so no release commit
changes the POMs: the workflow runs with `-Drevision=X.Y.Z`, and flatten-maven-plugin writes it into the published POMs.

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

1. **Green main.** CI passes on the commit to release.
2. **Tag it** `sapwood-java-vX.Y.Z`, on that commit: on GitHub, Releases → Draft a new release, a new tag with that
   name, and the commit's SHA as the target (not `main`, which can move). The tag's prefix keeps Java releases apart
   from the npm packages'.
3. **Run "Publish Sapwood for Java to Maven Central"** on the tag: Actions → that workflow → Run workflow, and under
   *Use workflow from* pick Tags → `sapwood-java-vX.Y.Z`. A run that is not on such a tag publishes nothing. The tag's
   commit must contain `.github/workflows/central-java.yml`, so the first release is the first tag after it was
   added.
4. With *auto_publish* off (the default), the deployment is uploaded and validated, then waits: open
   <https://central.sonatype.com/publishing/deployments>, check *Sapwood for Java X.Y.Z*, and click **Publish**.
5. It reaches `repo1.maven.org` within about 30 minutes. A re-run for a version already on Central skips instead of
   failing.
6. **Back to development:** set `revision` in `java/pom.xml` to the next version with `-SNAPSHOT`, in a pull request.

**Check the bundle without uploading**, with your own key, in `java/`:

```sh
MAVEN_GPG_PASSPHRASE=… mvn -Pcentral -pl sapwood-java -am -DskipTests -Drevision=X.Y.Z -DskipUpload=true deploy
```

It writes `target/central-publishing/central-bundle.zip`: the two POMs and `sapwood-java`'s jar, sources and javadoc
jars, each signed (`.asc`) and checksummed.
