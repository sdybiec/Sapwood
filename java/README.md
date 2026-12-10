# Sapwood for Java

The Java side of Sapwood. It uses Java EMF as a library rather than replacing it.

| Module | Role | Status |
| --- | --- | --- |
| `sapwood-java` | Protocol adapter over Java EMF: maps EMF change descriptions to and from the Sapwood Protocol | Planned (phase 2) |
| `sapwood-conformance-harness` | Runs conformance scenarios on Java EMF, and on emfjson-jackson for the emfjson format, and records traces | Records scenario traces (see `conformance/README.md`) |
| `sapwood-reference-server` | Minimal sync server for end-to-end tests; runs Cambium to upgrade older documents | Planned (phase 3) |

Requirements: Java 17 and Maven 3.9.

The reference server is test infrastructure: it is started by the test runner, keeps models in memory or plain XMI files, and is not hardened for production.
