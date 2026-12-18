# @emf-sapwood/xmi

XMI for **Sapwood for TypeScript**, interchangeable with Java EMF. One model. Every platform.

Status: phase 2 complete; its gate passed in December 2026. The writer and the reader are here, and files Java EMF wrote come back byte for byte: `Ecore.ecore`, the conformance metamodels and instance documents (`conformance/fixtures/xmi`).

```ts
import { ResourceSet } from "@emf-sapwood/core";
import { createXmiFormat, ecoreFormat, loadXmi, saveXmi, xmiFormat } from "@emf-sapwood/xmi";

const set = new ResourceSet();
set.resourceFormats.register("xmi", xmiFormat);
set.resourceFormats.register("ecore", ecoreFormat); // metamodels, as Java EMF stores them

const text = saveXmi(resource); // the document Java EMF would write
await resource.save();          // the same, through the set's URI handlers

// Java EMF's save options, under Sapwood's names:
saveXmi(resource, { encoding: "UTF-8", lineWidth: 80 });
// A file Java EMF wrote on Windows comes back byte for byte with its line delimiter:
saveXmi(resource, { lineDelimiter: "\r\n" });
// …and dates in the time zone of the machine that wrote it (UTC by default):
saveXmi(resource, { timeZone: "Europe/Berlin" });
set.resourceFormats.register("model", createXmiFormat({ encoding: "UTF-8" }));

loadXmi(other, text);           // text or bytes; throws if the document left errors
await other.load();             // the same, through the set's URI handlers
```

The reader builds what Java EMF builds from the same document, problems included: each is an error in `resource.errors`, and a load that left any throws after reading what it could. A document type declaration is refused. A resource remembers the encoding, XML version and XMI version of the document it was loaded from and saves with them unless the options say otherwise. Design notes are in `docs/decisions/0016-xmi-reader.md`.

The writer produces what Java EMF's XMI resource writes, with its default options or with the save options listed in ADR 0015, checked line by line against recordings in the conformance suite (`conformance/scenarios/xmi`). Design notes are in `docs/decisions/0015-xmi-writer.md`.

Group feature maps are read and written in the map's order (`docs/decisions/0018-feature-maps.md`). Mixed content is written with its text, comments and CDATA sections between the elements; reading keeps the elements only, as Java EMF does with default options (`docs/decisions/0019-mixed-content.md`). `xmi:Extension` elements are kept for their object and written again after its features, as Java EMF writes them; `xmiExtensions(resource)` gives them as a map from object to element trees (`docs/decisions/0026-xmi-extensions.md`). Wildcard maps stay empty, as with Java EMF's default options: what a class does not declare is a feature that is not found (`xmi/load-wildcards`).
