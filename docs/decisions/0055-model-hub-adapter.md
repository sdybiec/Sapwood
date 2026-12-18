# 0055. The Model Hub adapter

Status: accepted (December 2026).

## Context

The specification asks for an adapter that registers the runtime as an EMF Cloud Model Hub model service, serving get, edit by command, subscribe, validate, undo, redo and save, so Theia and VS Code extensions built on Model Hub use Sapwood without changes. Model Hub 1.0.4, as published on npm (`@eclipse-emfcloud/model-service`, `model-manager`, `model-validation`), keeps every model as a plain JSON object. Its model manager owns the model and a command stack per ID; commands change a working copy and are recorded as JSON Patch, which Model Hub uses for undo, redo, the dirty state and its change events. A contribution supplies persistence (`canHandle`, `loadModel`, `saveModel`), validators and a model service of its own.

Model Hub cannot hold EObjects: it copies and compares its models as JSON. So the model it holds must be the resource as JSON, and Sapwood's objects must be made from it when they are needed.

## Decision

- **A package of its own**, `@emf-sapwood/modelhub`, with `SapwoodModelServiceContribution`. It depends on the core and the validation package; Model Hub 1.0.x is a peer dependency, as the application provides the hub. The class implements Model Hub's `ModelServiceContribution` interface rather than extending its abstract class, whose optional members do not type-check under `exactOptionalPropertyTypes`.
- **The model Model Hub holds is the resource's emfjson.** `loadModel` loads the resource through a resource set the application makes (its packages, URI handlers and formats, so XMI works too) and writes it as emfjson. `saveModel` reads that JSON into a fresh resource and saves it through Sapwood's storage, in the resource's own format. `bigint` and `Decimal` values become strings, which the emfjson reader takes back exactly; Model Hub's JSON has no place for them.
- **Re-read per edit** (decided with the user over a live mirrored resource). `SapwoodModelService.edit(modelId, label, fn)` runs a Model Hub model-updater command: it reads the working copy into a fresh resource, runs `fn` on the objects, and writes the emfjson back into the working copy, from which Model Hub computes the JSON Patch. It is stateless and always agrees with Model Hub's undo and redo; it costs a read and a write of the whole model per edit. A mirror that keeps a live resource can come later if profiling needs it.
- **Validation** reads the model into a resource and runs Sapwood's Diagnostician on each root. Each diagnostic becomes a Model Hub diagnostic with its source, code and message, and a JSON Pointer to the object it reports on (`/books/1`), built from feature names and list indexes. `validate: false` leaves validation to the application.
- **Model IDs are URIs.** By default the contribution serves an ID when a handler of the resource set serves it and a format is registered for it; `canHandle` overrides this.

## Consequences

- An edit cannot turn a model with one root into one with several, since emfjson writes one root as an object and several as an array, and Model Hub's model must keep its shape; such an edit fails and leaves the model as it was. A model that may have several roots should start as an array.
- The adapter is tested against Model Hub's own implementation (`ModelHubImpl`) in seven tests: loading XMI or emfjson through storage, exact long values, edits with change events, undo, redo and the dirty state, saving, validation paths, and a failing edit. There is no Java EMF behavior to record: Model Hub is TypeScript.
- Model Hub needs a token for its first publish on npm, like any new package (ADR 0051).
