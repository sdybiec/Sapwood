# 0015 · The XMI writer and the format support API

Date: 2026-12-11 · Status: accepted

## Context

Phase 2 needs an XMI writer whose output equals Java EMF's byte for byte. The specification puts XMI in an add-on, `@sapwood/xmi`, so the core stays small. A format outside the core still has to do what the core's own emfjson does around a save: clear the resource's diagnostics, report errors with their notifications, and end with the modified-state notification.

## Decision

- **Implemented to recordings.** Ten `xmi/save-*` scenarios record the document Java EMF's XMI resource writes with its default options, line by line. The writer reproduces them; no rule in it comes from anywhere else. `conformance/README.md` describes the `saveXmi` step.
- **What the recordings show**, in short:
  - The header is `<?xml version="1.0" encoding="ASCII"?>`. A single root is the document element; no root or several roots sit under `xmi:XMI`. Indentation is two spaces and the document ends with a line break.
  - `xmlns:xsi` is declared only when `xsi:type` or `xsi:nil` appears. Package namespaces follow, in the order their classes are first written.
  - An object's features are written in feature order when set and not transient: single-valued attributes as XML attributes; many-valued attributes as one element each; an unsettable attribute set to null as `xsi:nil="true"`.
  - A cross-reference is one XML attribute of fragments when every target is an object of the same resource. Otherwise every target is an element with an `href`, relative to the resource where possible. A contained proxy, or a contained object that is a root of its own resource, is an `href` element too.
  - `xsi:type` is written when an object's class differs from the reference's type. `xmi:id` is written for an object the resource holds an ID for.
  - Characters outside ASCII are character references in lowercase hexadecimal. Attribute values and element text escape different sets of characters.
  - A reference to an object in no resource adds a `DanglingHREF` diagnostic to the resource's errors for each such reference, and the save fails.
- **Error kinds.** Java EMF fails a save with an unnamed `RuntimeException` for a character XML cannot hold; the harness records it as `IllegalArgument`, and Sapwood throws that. A dangling reference is `IllegalState`.
- **`formatSupport` in the core.** The core exports one object with the hooks a format needs: `beginLoad`, `endLoad`, `beginSave`, `endSave`, `reportError` and `directResourceOf`. It is public so add-ons do not reach into internals, and it is meant for format authors, not applications. A diagnostic gains an optional `kind`, which is what traces compare; message texts differ between the runtimes.
- **Scenarios for add-ons.** A scenario with `"requires": "xmi"` is skipped by the core's conformance test and run by the add-on's, which brings its steps to the core's runner as extensions. The core never depends on an add-on.
- **`xmiFormat`.** The package exports a `ResourceFormat` to register for an extension, with the content type `application/xmi+xml`. The core registers nothing for `.xmi` itself.

## Consequences

- The writer never resolves proxies; a proxy is written by its URI.
- Reading is not implemented: `xmiFormat.read` throws `Unsupported` until the reader lands.
- Only the default options are recorded. Other encodings, `KEEP_DEFAULT_CONTENT`, `SCHEMA_LOCATION`, line width and the rest need scenarios before they are built; UTF-8 in particular, since Java EMF's `.ecore` files use it.
- Not recorded yet: several packages or nested packages in one document, a package without a prefix, null entries in a many-valued attribute, derived features, feature maps, and `.ecore`-style references to data types in other documents.
- In element text only `]]>` is recorded with `>` escaped; the writer escapes `>` there after `]]` and nowhere else.
- `EDate` values are written in UTC (ADR 0014); a file Java EMF wrote in another time zone will not come back byte for byte until that is decided.
