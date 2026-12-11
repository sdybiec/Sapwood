# Phase 2 · Interchange — status

Scope (specification, Roadmap): XMI reader and writer, `EFactory` data types, proxies, change model, TypeScript code generator; version detection and multi-version registry.

Gate: byte-for-byte XMI round trip with Java EMF.

Phase 1 is complete; see [phase-1.md](phase-1.md). This table tracks what phase 2 adds. An item is done when its scenarios are recorded on Java EMF and pass.

| Item | Package | Status | Evidence |
| --- | --- | --- | --- |
| `EFactory` data types: `createFromString` and `convertToString` for every built-in type, on edge literals | `core` | Open | |
| Single precision for `EFloat`; an in-memory type for `EBigDecimal` | `core` | Open | Carried over from phase 1 (ADR 0006) |
| Custom data types: registered conversion functions | `core` | Open | |
| XMI writer | `xmi` | Open | |
| XMI reader (streaming, no DTD or external entities) | `xmi` | Open | |
| XMI: `xmi:id`, `xsi:type`, `href`, multiple roots, annotations, save options | `xmi` | Open | |
| XMI round trip of Java-written files, byte for byte (the gate) | `xmi` | Open | |
| Proxies across XMI documents: `href`, unresolvable references survive a save | `xmi` | Open | Async resolution itself is done in the core (ADR 0004) |
| Change model: `ChangeRecorder`, `ChangeDescription`, apply and reverse | `change` | Open | |
| Change model: the Sapwood Protocol change format; transactions | `change` | Open | |
| `sapwood-java`: protocol adapter over Java EMF's change model | Java | Open | |
| TypeScript code generator | `codegen` | Open | |
| Version detection from nsURI; multi-version package registry | `core` | Open | |

## Order of work

1. `EFactory` data types, because the XMI reader and writer convert every attribute through them.
2. XMI writer, then reader, then the round-trip gate.
3. Change model and the Java adapter.
4. Version detection and the multi-version registry.
5. Code generator.

## Decisions waiting

From the specification's open questions:

- **Decimal type** for `EBigDecimal`: a library or a minimal built-in type, given the core's no-dependency rule. Needed for the first item.
- **First consuming project**: which project adopts the runtime first.
- **Metamodel export**: whether the generator reads Cambium's `.evolution` model or Cambium's build emits the npm package. Needed before the code generator.
- **EMF baseline**: how behavior changes in later Java EMF releases are tracked.
