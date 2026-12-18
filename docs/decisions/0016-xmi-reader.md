# 0016 · The XMI reader

Date: 2026-12-11 · Status: accepted

## Context

Phase 2's gate is a byte-for-byte XMI round trip with Java EMF, so `@emf-sapwood/xmi` needs a reader that builds what Java EMF's XMI resource builds from the same document, and a writer that then gives the document back. The specification asks for a streaming reader with no DTD and no external entities. What Java EMF does with a document is not written down anywhere the clean-room rules allow, so every rule here comes from a recording.

## Decision

- **Implemented to recordings.** Twelve `xmi/load-*` scenarios hand Java EMF about 150 documents and record the notifications, the diagnostics, the objects and what a save then writes. `loadXmi(resource, document)` reproduces them. The harness steps are `loadXmi` and `diagnostics` (`conformance/README.md`).
- **Its own XML parser.** `src/xml.ts` is a small, strict, streaming XML 1.0 and 1.1 parser with no dependencies: line ends and attribute values normalized, the five predefined entities and character references, comments, processing instructions and CDATA. It has no DTD support at all.
- **Load bookkeeping** (`load-basic`, `load-twice`, `load-errors`):
  - Loading a resource that is loaded, or has contents, does nothing.
  - Each root is added after its own XML attributes are read; then `isLoaded` is set, then the modified state.
  - A problem is an error in `resource.errors` with a kind: `FeatureNotFound`, `ClassNotFound`, `PackageNotFound`, `IllegalValue`, `UnresolvedReference`, or `XMI` for a document that is not well-formed. Reading goes on after every kind but `XMI`, which keeps what was read before the mistake.
  - A load that left any error throws `IllegalArgument` at the end. The resource is loaded and keeps what was read.
  - A resource that generates IDs gives every loaded object without an `xmi:id` a generated one, contained objects included. An emfjson load does not (ADR 0008).
- **Names and prefixes** (`load-namespaces`, `load-roots`): package prefixes resolve through the `xmlns` declarations in scope, the default namespace included. Java EMF recognizes `xmi:` and `xsi:` by the literal prefix, whatever namespace it is bound to, and Sapwood does the same. Known: `xmi:id`, `xmi:version`, `xmi:type`, `xsi:type`, `xsi:nil`, `xsi:schemaLocation`, and `href`.
- **Values** (`load-values`, `load-nil`): attributes go through the factory's `createFromString`. A many-valued attribute in an XML attribute is split at spaces; as elements each takes its text as it is. Values are added without the uniqueness check, so a unique list can hold duplicates after a load; `formatSupport.insertUnchecked` exists for this. `xsi:nil="true"` sets null only on an unsettable feature whose type is not a Java primitive.
- **References** (`load-ids`, `load-hrefs`, `load-opposites`):
  - In an XML attribute, a token with `#` after its first character is a URI and becomes a proxy; a token with a `:` and no `#` is a type for the next token; anything else names an object of this resource by `xmi:id` (the last one wins), by ID attribute value (the first wins) or by path.
  - A target that was already read is taken at once. Otherwise the reference waits to the end of the document and is then put at its position in the list.
  - An `href` element is always a proxy, even to this document, and its own attributes and children are read into the proxy. When the proxy is for an object of this document and the reference has an opposite and is not a containment, it is replaced by the object at the end of the document, both ends included (`xmi/linked-groups`); without an opposite it stays a proxy (`xmi/load-groups`).
  - With an opposite, Java EMF reads only one side. A single reference whose opposite is many-valued is never read when it refers into this document, and kept as a proxy when it refers to another (`validation/unpaired-opposites`); a single one with a single opposite is read only when the target was already read; a many-valued one with a many-valued opposite and a target further on moves the object the other side added to its position. The rules are fitted to `load-opposites`, which has every combination in both directions.
- **The document's form is kept** (`load-malformed`, `load-roots`): the encoding, the XML version and the XMI version (2.0, or 2.1 for the `http://schema.omg.org/spec/XMI/2.1` namespace) of the document a resource was loaded from become the defaults of its next save, through an unload as well. Save options still override them. This changes ADR 0015's defaults for a loaded resource only.
- **Text or bytes.** Text is read as it is. Bytes are decoded by their byte order mark or declared encoding: UTF-8, US-ASCII, ISO-8859-1, and UTF-16 with a byte order mark.

## Where Sapwood differs from Java EMF

- **D8 (accepted): a document type declaration is refused.** Java EMF accepts `<!DOCTYPE …>` and expands the entities it declares. The specification says no DTD, so Sapwood reports an `XMI` error and reads nothing. `xmi/load-doctype` records Java EMF; `conformance/deviations.md` has the entry.
- **A root that names an enum or a data type**: Java EMF throws a `ClassCastException` and leaves no diagnostic. Sapwood reports `ClassNotFound`. Not in the suite; unit test.
- **Bytes the declared encoding cannot hold**: Java EMF reads them as U+FFFD without notice. Sapwood reports an `XMI` error, as it does for an encoding it does not know. Unit tests.
- **Duplicates in a list with an opposite**: Java EMF can leave the same object twice on both sides. Sapwood's lists refuse that state; the scenario leaves those documents out.

## Not done

- Mixed content and wildcards, `xmi:Extension` and annotations in documents. Group feature maps are recorded in `xmi/load-groups` (ADR 0018). Nested packages are recorded in `xmi/load-nested` (ADR 0015).
- Load options (Java EMF's `OPTION_RECORD_UNKNOWN_FEATURE` and the like): none is recorded.
- Other encodings, and UTF-16 without a byte order mark.
- `ResourceFormat.write` cannot store UTF-16, so a resource loaded from a UTF-16 document needs an explicit `encoding` to be saved through a resource set.
- The reader works on the whole document in memory; the parser underneath is a generator, so feeding it in pieces is possible later.

## Consequences

- `@emf-sapwood/xmi` exports `loadXmi` and `XmlError`, and `xmiFormat` reads as well as writes.
- The core gains `EList` support for unchecked insertion behind `formatSupport`, and clears a list of one diagnostic with a `REMOVE`, as Java EMF does.
- The round-trip gate now needs Java-written fixture files and the features listed under "Not done".
