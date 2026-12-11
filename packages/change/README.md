# @sapwood/change

Change recording for **Sapwood for TypeScript**, shaped like Java EMF's change model. One model. Every platform.

Status: phase 2, in progress. Recording, undo, redo and the serialized form are here and checked against traces recorded on Java EMF (`conformance/scenarios/change`). Transactions are not built yet.

```ts
import { ChangeRecorder } from "@sapwood/change";

const recorder = new ChangeRecorder();
recorder.beginRecording([resourceSet]); // or resources, or objects

book.eSet("title", "Sapwood");
shelf.eGet("books").add(book);

const change = recorder.endRecording(); // a ChangeDescription
change.applyAndReverse(); // undo; the description now redoes
change.applyAndReverse(); // redo; the description now undoes again
change.apply(); // undo for good; the description is left empty
```

A `ChangeDescription` holds, as in Java EMF:

- `objectChanges`: for each changed object, a `FeatureChange` per feature with the state to go back to. For a many-valued feature it carries `ListChange`s (`ADD`, `REMOVE`, `MOVE`) that lead back to the earlier list.
- `objectsToDetach`: objects that joined the model while recording.
- `objectsToAttach`: objects that left it, kept so that undo can bring them back.
- `resourceChanges`: the earlier contents of resources whose roots changed.

`recorder.summarize()` returns the description so far without stopping.

## Sending a change

A description is written as the emfjson document Java EMF's own change model gives, so a Java server reads it and applies it with `ChangeDescription.apply()`:

```ts
import { loadChangeDescription, saveChangeDescription } from "@sapwood/change";

const document = saveChangeDescription(change, "mem:/models/change.json");
// ... on the other side, with the same resources loaded:
const received = loadChangeDescription(document, "mem:/models/change.json", resourceSet);
received.apply();
```

References to model objects are relative to the URI given. Objects to attach travel in full and arrive as new objects.

## Limits

- A recorder given a resource set follows the resources in it when recording begins, not ones created later.
- The description is a plain object, not a model object: an object waiting in `objectsToAttach` has no container, where Java EMF's is contained by the description.
- Feature maps are not recorded on Java EMF yet.

Design notes: `docs/decisions/0021-change-recording.md` and `0022-change-descriptions-as-emfjson.md`.
