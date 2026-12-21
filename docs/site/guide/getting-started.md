# Getting started

This page loads a metamodel, builds a small model, saves it as Java EMF would and undoes an edit. It needs Node.js 22 or a current browser.

## Install

```bash
npm install @emf-sapwood/core @emf-sapwood/xmi @emf-sapwood/edit
```

`@emf-sapwood/core` is the runtime: metamodels, objects, notifications, resources and emfjson. `@emf-sapwood/xmi` reads and writes XMI, including `.ecore` files. `@emf-sapwood/edit` adds commands with undo and redo.

## A first model

The example uses a library metamodel with libraries, shelves and books: a `Library` contains `shelves`, and a `Shelf` contains `books`, whose opposite is each book's `shelf`.

<<< ./examples/getting-started.ts

It prints the model as XMI and as emfjson, both as Java EMF writes them, and then `Dune`:

```xml
<?xml version="1.0" encoding="ASCII"?>
<library:Library xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:library="http://sapwood.example/conformance/library/1.0.0">
  <shelves>
    <books title="Dune"/>
  </shelves>
</library:Library>
```

```json
{"eClass":"http://sapwood.example/conformance/library/1.0.0#//Library","shelves":[{"books":[{"title":"Dune"}]}]}
```

## Typed classes instead of strings

The example uses the reflective API: `eGet("title")`, `eSet("title", …)`. For an application, generate typed classes from the `.ecore` file with [`@emf-sapwood/codegen`](/packages/codegen), as a Vite plugin or from the command line:

```ts
import { LibraryFactory } from "./generated/index.js";

const book = LibraryFactory.createBook();
book.title = "Dune"; // the same notification as eSet
```

## Where to go next

- [Concepts](./concepts): metamodels, resources, notifications and changes.
- [Metamodel versions](./versions): what happens when a document is older or newer than your metamodel.
- Storage in the browser: [`@emf-sapwood/storage`](/packages/storage).
- Keeping a model in step with a server: [`@emf-sapwood/sync`](/packages/sync).
- UI: [`@emf-sapwood/signals`](/packages/signals), [`@emf-sapwood/react`](/packages/react) and [`@emf-sapwood/jsonforms`](/packages/jsonforms).
