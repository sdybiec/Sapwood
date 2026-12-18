# 0015 · The XMI writer and the format support API

Date: 2026-12-11 · Status: accepted · A loaded resource saves with its document's encoding, XML version and XMI version by default: see ADR 0016

## Context

Phase 2 needs an XMI writer whose output equals Java EMF's byte for byte. The specification puts XMI in an add-on, `@emf-sapwood/xmi`, so the core stays small. A format outside the core still has to do what the core's own emfjson does around a save: clear the resource's diagnostics, report errors with their notifications, and end with the modified-state notification.

## Decision

- **Implemented to recordings.** Ten `xmi/save-*` scenarios record the document Java EMF's XMI resource writes with its default options, line by line. The writer reproduces them; no rule in it comes from anywhere else. `conformance/README.md` describes the `saveXmi` step.
- **What the recordings show**, in short:
  - The header is `<?xml version="1.0" encoding="ASCII"?>`. A single root is the document element; no root or several roots sit under `xmi:XMI`. Indentation is two spaces and the document ends with a line break.
  - `xmlns:xsi` is declared only when `xsi:type` or `xsi:nil` appears. Package namespaces follow, in the order of their prefixes.
  - An object's features are written in feature order when set and not transient: single-valued attributes as XML attributes; many-valued attributes as one element each; an unsettable attribute set to null as `xsi:nil="true"`.
  - A cross-reference is one XML attribute of fragments when every target is an object of the same resource. Otherwise every target is an element with an `href`, relative to the resource where possible. A contained proxy, or a contained object that is a root of its own resource, is an `href` element too.
  - `xsi:type` is written when a contained object's class differs from the reference's type. For a reference into another document, the target's class is stated only when the reference's type is abstract (`xmi/save-reference-types`, `xmi/annotations`): a reference to `EObject`, or to a concrete class holding a subclass, states nothing and reads back as a proxy of the reference's type. `xmi:id` is written for an object the resource holds an ID for.
  - Characters outside ASCII are character references in lowercase hexadecimal. Attribute values and element text escape different sets of characters.
  - A reference to an object in no resource adds a `DanglingHREF` diagnostic to the resource's errors for each such reference, and the save fails.
- **Error kinds.** Java EMF fails a save with an unnamed `RuntimeException` for a character XML cannot hold; the harness records it as `IllegalArgument`, and Sapwood throws that. A dangling reference is `IllegalState`.
- **`formatSupport` in the core.** The core exports one object with the hooks a format needs: `beginLoad`, `endLoad`, `beginSave`, `endSave`, `reportError` and `directResourceOf`. It is public so add-ons do not reach into internals, and it is meant for format authors, not applications. A diagnostic gains an optional `kind`, which is what traces compare; message texts differ between the runtimes.
- **Scenarios for add-ons.** A scenario with `"requires": "xmi"` is skipped by the core's conformance test and run by the add-on's, which brings its steps to the core's runner as extensions. The core never depends on an add-on.
- **`xmiFormat`.** The package exports a `ResourceFormat` to register for an extension, with the content type `application/xmi+xml`. The core registers nothing for `.xmi` itself.

## Save options (added 2026-12-11)

Four more scenarios (`xmi/save-encoding`, `save-options`, `save-options-content`, `save-line-width`) record Java EMF's save options. `saveXmi(resource, options)` takes them under Sapwood's names; `createXmiFormat(options)` makes a format that saves with them.

| Java EMF option | Sapwood | What the recordings show |
| --- | --- | --- |
| `ENCODING` | `encoding` | The header names it as given; names match in any case. `ASCII` and `US-ASCII` write characters above U+007F as references, `ISO-8859-1` those above U+00FF, `UTF-8` and `UTF-16` none |
| `DECLARE_XML` | `declareXml` | `false` leaves the XML declaration out |
| `XML_VERSION` | `xmlVersion` | The header's version. Under `1.1` a control character is a reference (`&#x1;`) where `1.0` fails; U+0000 fails in both |
| `FORMATTED` | `formatted` | `false` writes the elements with no line breaks or indentation; the declaration keeps its line and the document its final line break |
| `LINE_WIDTH` | `lineWidth` | See below |
| `KEEP_DEFAULT_CONTENT` | `keepDefaultContent` | An attribute that is not set is written when the metamodel gives it a default value literal, unsettable or not. A default the data type implies, such as 0, is not |
| `SAVE_TYPE_INFORMATION` | `saveTypeInformation` | `xsi:type` on every contained element and every `href` element, not on roots |
| `USE_ENCODED_ATTRIBUTE_STYLE` | `useEncodedAttributeStyle` | Every cross-reference is an attribute of URIs: `#fragment` in the same document, a document URI otherwise, preceded by the class and a space when it would otherwise be in `xsi:type` (that is, when the reference's type is abstract) |
| `LINE_DELIMITER` | `lineDelimiter` | Added later; see ADR 0027 |
| `PROCESS_DANGLING_HREF` | `processDanglingHref` | `THROW` is the default. `RECORD` adds the errors and leaves the references out; `DISCARD` leaves them out silently. A reference left with no targets is not written |

**Line width.** Before each attribute, if the line so far is longer than the width, the attribute starts a new line, indented four spaces past its element; otherwise it follows a space. On the document element the namespace declarations are laid out this way first. The element's own attributes are then laid out as if the declarations were not there, except that the first of them breaks when the declarations' last line is longer than the width. The rule was fitted to recordings of every width from 0 to 300 on three documents and matches all of them; the suite keeps the widths at which the output changes.

**Characters XML cannot hold.** U+FFFE and U+FFFF fail the save, like control characters. Half of a surrogate pair cannot be put in a trace; Sapwood refuses it too.

**Where Sapwood refuses instead of following:**

- An encoding other than the five above. Java EMF accepts any name its JVM knows and writes `?` for what the encoding cannot hold, so the document loses characters without notice. Sapwood throws `IllegalArgument`.
- `lineWidth` with `formatted: false`. Java EMF combines them, but only one width is recorded, so it is `Unsupported`.
- `createXmiFormat` with `UTF-16`: the recording holds the text, not the bytes.

**Schema location and namespace order (added 2026-12-11).** Two more scenarios, `xmi/save-schema-location` and `xmi/save-two-packages`:

- `SCHEMA_LOCATION` (`schemaLocation`) writes `xsi:schemaLocation="nsURI location"` as the last attribute of the header, and declares `xmlns:xsi` for it. It is written for a package stored in a resource whose URI is not the package's namespace URI. The location is relative to the document where the two URIs allow it, as an `href` is, and absolute otherwise.
- Namespace declarations for packages are in the order of their prefixes, not of first use. The first version of the writer had first use, which no recording covered; it is corrected.
- In Sapwood a root package has a location only when it is a root of a resource. A registered package usually is in none, and then nothing is written.
- A nested package (`xmi/save-nested`) is located at its outermost package's resource and its own fragment, `nested.ecore#//inner/deep`. When that resource's URI is the outer namespace, which is where Java EMF keeps a registered package and where Sapwood counts one that is in no resource, the location is `<outer nsURI>#//inner/deep`. A package that is a root but not the first is not recorded.
- With several located packages the pairs follow the order of the prefixes. That order is not recorded: a scenario has one metamodel besides Ecore, and Ecore has no location.
- Java EMF writes the location raw, so a `&` or `<` in it makes the document unreadable. Sapwood escapes it like any attribute value.
- The scenario step `setMetamodelUri` moves the scenario's metamodel for these recordings; `conformance/README.md` describes it.

**Recorded and not built:**

- `ESCAPE_USING_CDATA`: Java EMF writes a character the encoding cannot hold raw inside the CDATA section, which corrupts an ASCII document.
- `SKIP_ESCAPE`: writes values raw, so `&` and `<` make the document unreadable.
- `SKIP_ESCAPE_URI` changed nothing in the recordings.

A side finding: clearing a resource's errors reports `wasSet` true when there were errors. The core now does the same.

## Consequences

- The writer never resolves proxies; a proxy is written by its URI.
- Reading is not implemented: `xmiFormat.read` throws `Unsupported` until the reader lands.
- Nested packages need nothing special (`xmi/save-nested`, `load-nested`, `load-nested-unregistered`): each is known by its own namespace and prefix, and one that is not in the registry is a package that is not found, whatever its outer package. Java EMF registers one package at a time, and so does `PackageRegistry.register`.
- Derived and volatile features (added 2026-12-13, `xmi/derived-features`): unlike emfjson, XMI writes a derived attribute like any other. Whether a feature is derived or volatile plays no part; transient features are not written. Reading sets transient features too, and a feature that cannot be changed is an error (`IllegalValue`). Sapwood already behaved so; the scenario records it.
- Not recorded yet: a package without a prefix, null entries in a many-valued attribute, mixed content and wildcards (group feature maps are in ADR 0018), and `.ecore`-style references to data types in other documents.
- In element text only `]]>` is recorded with `>` escaped; the writer escapes `>` there after `]]` and nowhere else.
- `EDate` values are written in UTC (ADR 0014); a file Java EMF wrote in another time zone will not come back byte for byte until that is decided.
