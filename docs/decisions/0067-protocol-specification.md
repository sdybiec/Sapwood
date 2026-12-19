# 0067. The Sapwood Protocol's own specification, version and schema

Date: 2026-12-19 · Status: accepted

## Context

The Sapwood Protocol (the change format, the session messages, the editing sequence and the version handshake) lived in the architecture specification's "Java reference server" section. The specification's document set planned to split it out, and its open question asked when, and whether its schema would be versioned apart from the implementations. Principle 2 says the protocol is "defined by a schema and prose", but there was no schema. Sapwood for Java (0.1.0) and Sapwood for TypeScript (0.4.0) release on their own versions, so neither number said which protocol a client or server speaks. 1.0's compatibility promise will cover the protocol either way.

## Decision

- **Split now, before 1.0.** The protocol moves to `docs/spec/sapwood-protocol.md`. The architecture specification keeps a pointer where the text was, and its open question is closed.
- **Its own version, carried in `open`.** The protocol has a semantic version independent of the implementations, starting at 0.1.0 and becoming 1.0 with Sapwood for TypeScript 1.0. Below 1.0 a minor version may break compatibility, so parties agree when their versions share the major and, below 1.0, the minor.
  - `open` must carry `protocol`. The reference server answers a missing or unsupported version with an `error` about that resource and opens nothing. The HTTP fallback checks a `protocol` query parameter when it is given.
  - `@emf-sapwood/sync` exports `PROTOCOL_VERSION` and sends it in every `open`; the reference server has `ReferenceServer.PROTOCOL_VERSION`.
- **A JSON Schema, checked in tests.** `docs/spec/protocol/sapwood-protocol.schema.json` defines the session messages and `change-description.schema.json` the change format (JSON Schema 2020-12). Where they disagree with the prose, the prose wins and the schema is fixed.
  - The sync tests check every message the TypeScript client sends (to scripted transports and to the real server), and every message the Java reference server sends in the end-to-end tests; a test fails on any violation.
  - A test checks every change description Java EMF wrote in the conformance traces, and that the schema refuses malformed messages.
  - Ajv is a development dependency of the workspace only; no package depends on it.

## Consequences

- Clients built on Sapwood for TypeScript 0.4.0 or earlier send no `protocol`, so a reference server from this change refuses their `open`. Both sides of the protocol are in this repository, and the sync add-on has no adopter yet (ADR 0049), so nothing outside breaks.
- Writing the schema showed one thing the prose had not said: changes in a session are written with emfjson's ID option, so every object in a change carries `"@id"`, `null` when it has none. The protocol specification now says so.
- Java's server tests send hand-built messages and are not checked against the schema; what the Java server sends is checked through the end-to-end tests, and what it reads is what the TypeScript client sends.
- `close` is a client message only: the server never sends one, and the protocol table now says so.
