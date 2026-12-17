# Sapwood for Java

The Java side of Sapwood. It uses Java EMF as a library rather than replacing it.

| Module | Role | Status |
| --- | --- | --- |
| `sapwood-java` | Protocol adapter over Java EMF: maps EMF change descriptions to and from the Sapwood Protocol | `ChangeFormat` reads and writes the change format; `Workspace` applies clients' changes with versions and conflict checks (ADR 0030) |
| `sapwood-conformance-harness` | Runs conformance scenarios on Java EMF, on emfjson-jackson for the emfjson format and on EMF.Edit for commands, and records traces | Records scenario traces (see `conformance/README.md`) |
| `sapwood-reference-server` | Minimal sync server for end-to-end tests; runs Cambium to upgrade older documents | Serves the protocol over WebSocket, with an HTTP fallback, upgrades through Cambium, validation and XMI storage (ADR 0030, 0035, 0036, 0040, 0041) |

Requirements: Java 17 and Maven 3.9.

`sapwood-java` is published to Maven Central as `com.humanfactor.sapwood:sapwood-java`, starting at 0.1.0; the reference server and the conformance harness are test infrastructure and are not published. Cambium's `emodel:write-manifest` goal uses it from a model project's classpath. `java/RELEASING.md` describes a release.

```xml
<dependency>
  <groupId>com.humanfactor.sapwood</groupId>
  <artifactId>sapwood-java</artifactId>
  <version>0.1.0</version>
</dependency>
```

The Java EMF release the conformance traces are recorded on, the baseline, is pinned in `pom.xml`. `emf-canary.sh` re-records the traces on the newest releases without changing the pins and lists the traces whose behavior changed; the `EMF canary` workflow runs it weekly (ADR 0046).

```java
// Write a recorded change, and read one that Sapwood for TypeScript sent:
byte[] document = ChangeFormat.write(change, URI.createURI("mem:/models/change.json"), resourceSet);
ChangeDescription received = ChangeFormat.read(document, URI.createURI("mem:/models/change.json"), resourceSet);
received.apply();
```

`ChangeFormat.read` resolves the description's references against the resource set, so applying it puts the model's own objects in place, not proxies. The conformance harness records the `change/emfjson*` scenarios through this class, so what it writes is what Sapwood for TypeScript is checked against. Its own tests run with `mvn -pl sapwood-java test` in `java/`.

Run the reference server with `mvn -pl sapwood-reference-server exec:java -Dexec.args="--port 8080 ../conformance/metamodels/library.ecore"` in `java/` (after `mvn install -DskipTests`); `--document <uri> <file.json>` loads an emfjson document at start, and port 0 picks a free port. `--http-port n` also opens the HTTP fallback (ADR 0035): `GET /resource?uri=…[&version=n][&nsURI=…][&hash=…]` loads, `POST /change` saves, `POST /upgrade` upgrades. `--store <dir>` keeps documents as plain XMI files in a directory, with their IDs as `xmi:id`s, and loads those already there at start (ADR 0041). `--validate` rejects a change that adds a Java EMF validation error the document did not have (ADR 0040). `--conformance <dir>` turns on the live oracle (ADR 0039): `POST /oracle` with a scenario runs it on Java EMF and answers with its trace, as `conformance/README.md` describes. `--evolution <class> <model directory>` loads a metamodel lineage for upgrades through Cambium (ADR 0036); the test lineage is `--evolution dev.sapwood.server.ShelfEvolution ../conformance/metamodels/evolution`, with the server's test classes on the class path. Its end-to-end tests run with `mvn -pl sapwood-reference-server test`. With `-Dsapwood.trace=true` (for the tests, `-DargLine=-Dsapwood.trace=true`) the server prints every connection and message to stderr; an answer it cannot send because the connection is no longer open is always reported there. When a server test gets no answer within 10 seconds, its failure says whether the socket closed and dumps every thread.

The reference server is test infrastructure: it is started by the test runner, keeps models in memory or, with `--store`, in plain XMI files, and is not hardened for production.

`dev.sapwood.protocol.MetamodelHash` computes a metamodel's content hash, the same one Sapwood for TypeScript's `metamodelHash` gives (ADR 0038). The server checks the `hash` that `open` carries against it.
