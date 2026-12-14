# Sapwood for Java

The Java side of Sapwood. It uses Java EMF as a library rather than replacing it.

| Module | Role | Status |
| --- | --- | --- |
| `sapwood-java` | Protocol adapter over Java EMF: maps EMF change descriptions to and from the Sapwood Protocol | `ChangeFormat` reads and writes the change format; session messages come with the reference server (phase 3) |
| `sapwood-conformance-harness` | Runs conformance scenarios on Java EMF, on emfjson-jackson for the emfjson format and on EMF.Edit for commands, and records traces | Records scenario traces (see `conformance/README.md`) |
| `sapwood-reference-server` | Minimal sync server for end-to-end tests; runs Cambium to upgrade older documents | Planned (phase 3) |

Requirements: Java 17 and Maven 3.9.

```java
// Write a recorded change, and read one that Sapwood for TypeScript sent:
byte[] document = ChangeFormat.write(change, URI.createURI("mem:/models/change.json"), resourceSet);
ChangeDescription received = ChangeFormat.read(document, URI.createURI("mem:/models/change.json"), resourceSet);
received.apply();
```

`ChangeFormat.read` resolves the description's references against the resource set, so applying it puts the model's own objects in place, not proxies. The conformance harness records the `change/emfjson*` scenarios through this class, so what it writes is what Sapwood for TypeScript is checked against. Its own tests run with `mvn -pl sapwood-java test` in `java/`.

The reference server is test infrastructure: it is started by the test runner, keeps models in memory or plain XMI files, and is not hardened for production.
