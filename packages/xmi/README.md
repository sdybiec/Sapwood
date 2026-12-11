# @sapwood/xmi

XMI for **Sapwood for TypeScript**, interchangeable with Java EMF. One model. Every platform.

Status: phase 2, in progress. The writer is here; the reader is not.

```ts
import { ResourceSet } from "@sapwood/core";
import { createXmiFormat, saveXmi, xmiFormat } from "@sapwood/xmi";

const set = new ResourceSet();
set.resourceFormats.register("xmi", xmiFormat);

const text = saveXmi(resource); // the document Java EMF would write
await resource.save();          // the same, through the set's URI handlers

// Java EMF's save options, under Sapwood's names:
saveXmi(resource, { encoding: "UTF-8", lineWidth: 80 });
set.resourceFormats.register("model", createXmiFormat({ encoding: "UTF-8" }));
```

The writer produces what Java EMF's XMI resource writes, with its default options or with the save options listed in ADR 0015, checked line by line against recordings in the conformance suite (`conformance/scenarios/xmi`). Design notes are in `docs/decisions/0015-xmi-writer.md`.
