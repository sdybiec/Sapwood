# 0034 · Package boundaries, UTC on the wire, server scope and the Bindery interface

## Context

Four open questions in the specification bore on phase 3. They were decided together in December 2026, on the recommendations below.

## Decision

- **Package boundaries.** The editing domain stays a separate package, `@emf-sapwood/edit` (ADR 0029). Its undo depends on `@emf-sapwood/change`, and the core keeps no runtime dependencies; Bindery, the first adopter, and read-only applications do not need commands. Whether validation stays in `@emf-sapwood/edit` is a separate question: it needs only the core, and an application may want to validate without commands.
- **UTC on the wire.** Documents and change descriptions in Sapwood Protocol messages write dates in UTC. An `EDate` is a point in time; its zone only decides how it is written, so nothing is lost, and every party writes the same text for the same model. Files keep the `timeZone` option (ADR 0028). On the Java side, `ChangeFormat.idMapper()` writes dates as emfjson-jackson does by default, a local time without an offset, fixed to UTC whatever zone the JVM runs in (`UtcDatesTest`). Before this it wrote epoch milliseconds, which Sapwood read but which did not match the clients' text.
- **Reference server scope.** The minimal reference server of ADR 0030 is the server for phase 3 and its gate. The conformance suite does not run against EMF.cloud's Java Model Server: it speaks its own protocol and adds little coverage of EMF behavior, since it runs on Java EMF too. Meeting EMF.cloud belongs to the later Model Hub adapter (`modelhub`).
- **Bindery interface.** The TypeScript Bindery interface (New, Open, Save, Save As, Close over engines) lives in Bindery, on top of `@emf-sapwood/core`, as add-ons depend on the core. Sapwood ships the general storage pieces: `URIHandler` and, in the later browser-storage package, the OPFS and IndexedDB handlers that Bindery's browser engines use.

## Consequences

- Validation's place is a new open question.
- Bindery needs a TypeScript build and release of its own.
- The Model Hub adapter phase takes on interoperating with EMF.cloud.
