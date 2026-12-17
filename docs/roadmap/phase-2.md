# Phase 2 · Interchange — status

Scope (specification, Roadmap): XMI reader and writer, `EFactory` data types, proxies, change model, TypeScript code generator; version detection and multi-version registry.

Gate: byte-for-byte XMI round trip with Java EMF.

**Gate passed on 2026-12-14**, declared by the user. All 200 scenarios pass against traces recorded on Java EMF 2.44.0 (XMI 2.41.0, change model 2.18.0, emfjson-jackson 2.3.0). Byte for byte, Sapwood reads and writes back `Ecore.ecore`, the conformance metamodels and instance documents, sixteen of Cambium's metamodels and three of its Gutenberg documents of about 4 MB. Eight deviations are accepted (`conformance/deviations.md`). Not covered by the gate: the text of mixed content, which Java EMF does not read back with default options, and `.genmodel` files, which wait on Cambium's evolution manifest and carry over to phase 3. Phase 2 is complete; work continues in [phase-3.md](phase-3.md).

This table tracks what phase 2 adds. An item is done when its scenarios are recorded on Java EMF and pass.

| Item | Package | Status | Evidence |
| --- | --- | --- | --- |
| `EFactory` data types: `createFromString` and `convertToString` for every built-in type, on edge literals | `core` | Done | `datatypes/*` (7 scenarios, about 400 literals); ADR 0014; deviation D7 |
| Single precision for `EFloat`; an in-memory type for `EBigDecimal` | `core` | Done | Literals and values set on an attribute are rounded to single precision (`datatypes/float-values`), and `Decimal` holds `EBigDecimal` (ADR 0014). emfjson reads and writes both exactly (`emfjson/load-decimals`, `emfjson/save-decimals`, ADR 0006) |
| Custom data types: registered conversion functions | `core` | Done | `EFactory.setConversion`; `packages/core/test/datatypes.test.ts` |
| XMI writer | `xmi` | Done | `@sapwood/xmi`: twenty-two `xmi/save-*` scenarios, with eleven save options including UTF-8, line width, the line delimiter and `xsi:schemaLocation` (ADRs 0015, 0027). Nested packages (`xmi/save-nested`), group feature maps (`xmi/save-groups`, ADR 0018) and mixed content (`xmi/save-mixed`, ADR 0019) are recorded. Extensions are written again after their object's features (ADR 0026). Derived and volatile features are written like any other (`xmi/derived-features`). Wildcard maps are never filled with default options, so nothing is open for them (`xmi/load-wildcards`) |
| XMI reader (streaming, no DTD or external entities) | `xmi` | Done | `loadXmi`: twelve `xmi/load-*` scenarios covering values, IDs, `href`, opposites, namespaces, malformed documents and encodings (ADR 0016, deviation D8). Nested packages (`xmi/load-nested`), group feature maps (`xmi/load-groups`, ADR 0018) and mixed content with default options (`xmi/load-mixed`, ADR 0019) are recorded. `xmi:Extension` elements are kept for their object and written again (`xmi/load-extensions`, `xmi/extensions-follow-objects`, ADR 0026). Undeclared elements and attributes are features not found, wildcards or not (`xmi/load-wildcards`). Java EMF's extended metadata dialect, the only mode in which it reads the text of mixed content, is left out by decision (ADR 0019) |
| XMI: `xmi:id`, `xsi:type`, `href`, multiple roots, annotations, save options | `xmi` | Done | IDs: `xmi/load-ids`, `xmi/save-ids`, `xmi/save-resource-ids`, `xmi/save-generated-ids`. Types: `xmi/save-types`, `xmi/save-href-types`, `xmi/save-reference-types` (a reference into another document states the target's class only when the reference's type is abstract). References to other documents: `xmi/load-hrefs`, `xmi/save-cross-resource`. Several roots: `xmi/load-roots`, `xmi/save-two-packages`. Annotations: `xmi/annotations` (details with escapes, null keys and values, repeated keys; references; contents; nested annotations), `xmi/round-trip-ecore` and the Cambium metamodels. Save options: eleven, in `xmi/save-options`, `xmi/save-options-content` and others (ADRs 0015, 0027) |
| Feature maps: groups of features kept in one order; mixed content | `core`, `xmi` | Done | `featuremaps/*` (6 scenarios), `xmi/*-groups` (4) and `xmi/*-mixed` (2); ADRs 0018 and 0019; deviation D9. Members with opposites: `featuremaps/group-opposites` and `xmi/linked-groups`. Wildcard maps stay empty with default options, as in Java EMF (`xmi/load-wildcards`); filling them needs the extended metadata mode, left out by decision. Not recorded: a document that saves both ends of a member's reference |
| XMI round trip of Java-written files, byte for byte (the gate) | `xmi` | Done | Five `xmi/round-trip-*` scenarios: `Ecore.ecore`, the nine conformance metamodels and six instance documents, one with a group feature map, come back byte for byte, also after proxies are resolved (ADR 0017). Extensions come back as Java EMF writes them (`xmi/load-extensions`, ADR 0026). Files from a real project: fourteen of Cambium's metamodels and three Gutenberg documents of about 4 MB, most written on Windows, come back byte for byte with the `lineDelimiter` save option (`xmi/round-trip-cambium-metamodels`, `xmi/round-trip-gutenberg-*`, ADR 0027). Library 2.4.0's metamodel refers to Person in another file, which both harnesses now load. Not covered: the text of mixed content, which Java EMF itself does not read back with default options; `.genmodel` files, whose metamodel Sapwood does not have. The gate passed on 2026-12-14. |
| Proxies across XMI documents: `href`, unresolvable references survive a save | `core`, `xmi` | Done | `xmi/load-hrefs`, `xmi/save-cross-resource`, and loading on demand from stored documents: `xmi/demand-load`, `xmi/load-stored` (ADR 0020) |
| Change model: `ChangeRecorder`, `ChangeDescription`, apply and reverse | `change` | Done | `change/*` (9 scenarios), ADR 0021. Open: feature maps and proxies in a recording |
| Change model: the Sapwood Protocol change format; transactions | `change` | Done | The change description as emfjson, as Java EMF writes it: `change/emfjson`, and with IDs: `change/emfjson-ids` (ADR 0022). Transactions: `Transactions`, Sapwood's own design with unit tests (ADR 0023). Left to the synchronization phase: an object that returns to a resource has lost its ID |
| `sapwood-java`: protocol adapter over Java EMF's change model | Java | Done | `dev.sapwood.protocol.ChangeFormat` writes and reads the change format and resolves references on read; the harness records `change/emfjson*` through it, with no trace changed (ADR 0022). Session messages belong to the reference server, phase 3 |
| TypeScript code generator | `codegen` | Partly | `@sapwood/codegen` with a CLI: package module with embedded emfjson metamodel, feature constants, factory, one interface and class per `EClass`, enums as frozen literals, `eGet` and `eSet` typed by feature ID, operations and derived features with hand-written bodies in files the generator never overwrites nested packages in folders (ADR 0025). The library, shapes and nested scenarios, XMI ones included, pass on the generated classes. A Vite and Rollup plugin generates on build and on change. Not yet: `.genmodel` and the Cambium manifest, carried over to phase 3. |
| Version detection from nsURI; multi-version package registry | `core` | Done | `versionOf`, `PackageRegistry.versions` and `require`, `ResourceFormat.rootNsURI` for XMI and emfjson, `VersionMismatch` and `readOnlyOlderVersions` in `Resource.load`; Sapwood's own design with unit tests (ADR 0024) |

## Order of work

1. `EFactory` data types, because the XMI reader and writer convert every attribute through them.
2. XMI writer, then reader, then the round-trip gate.
3. Change model and the Java adapter.
4. Version detection and the multi-version registry.
5. Code generator.

## Decisions waiting

From the specification's open questions; they did not block the gate and carry over to phase 3:

- **Time zone of `EDate` literals**: Sapwood writes UTC; Java EMF writes the JVM's zone. This decides whether a file Java wrote outside UTC round-trips byte for byte.
- **First consuming project**: decided. Bindery first. Vellum uses the core and syncs through Vellum, not the sync add-on (ADR 0049). Whether Bindery's TypeScript interface lives here or in Bindery is still open (specification, Open questions).
- **Metamodel export**: decided. Cambium's build exports a plain evolution manifest (versions in order, each `.ecore`, nsURI and hash) and the generator reads it. The manifest's format is to be agreed with Cambium; the generator's manifest input comes after it.
- **EMF baseline**: how behavior changes in later Java EMF releases are tracked.
