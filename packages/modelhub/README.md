# @emf-sapwood/modelhub

**Sapwood for TypeScript** as an [EMF Cloud Model Hub](https://eclipse.dev/emfcloud/documentation/overview) model service, so Theia and VS Code extensions built on Model Hub load, edit, validate and save Sapwood models without changes. One model. Every platform.

Status: phase 4. Model Hub 1.0.x (`@eclipse-emfcloud/model-service`, `model-manager` and `model-validation`) is a peer dependency.

```ts
import { ResourceSet } from "@emf-sapwood/core";
import { SapwoodModelServiceContribution, type SapwoodModelService } from "@emf-sapwood/modelhub";

modelHub.addModelServiceContribution(
  new SapwoodModelServiceContribution({
    id: "sapwood",
    createResourceSet: () => {
      const set = new ResourceSet();
      set.packageRegistry.register(LibraryPackage);
      set.uriConverter.handlers.push(fileHandler);
      return set;
    },
  }),
);

const sapwood = modelHub.getModelService<SapwoodModelService>("sapwood")!;
await modelHub.getModel("file:/projects/library.xmi");
await sapwood.edit("file:/projects/library.xmi", "Rename", (resource) => {
  resource.contents.get(0).eSet("name", "Town");
});
await modelHub.undo("file:/projects/library.xmi");
await modelHub.save("file:/projects/library.xmi");
```

| Model Hub operation | Served by |
| --- | --- |
| get | The resource loaded through the resource set's URI handlers and formats (XMI, emfjson, any other), handed to Model Hub as emfjson |
| edit by command | `SapwoodModelService.edit` or `.command`: your function changes EObjects; Model Hub records the JSON Patch |
| subscribe | Model Hub's own change events, with the JSON Patch of each edit |
| validate | Sapwood's Diagnostician, each diagnostic with a JSON Pointer to its object |
| undo, redo, dirty state | Model Hub's command stack |
| save | The model read back into a resource and saved through Sapwood's storage, in its own format |

Model Hub holds models as plain JSON, so `ELong` and `EBigDecimal` values appear there as strings, exactly. Each edit, validation and save reads the model into a fresh resource, so it costs time in proportion to the model's size. See [ADR 0055](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0055-model-hub-adapter.md).
