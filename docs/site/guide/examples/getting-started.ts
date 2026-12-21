import { readFileSync } from "node:fs";
import { create, ResourceSet, saveEmfJson, type EClass, type EList, type EObject, type EPackage } from "@emf-sapwood/core";
import { loadXmi, saveXmi } from "@emf-sapwood/xmi";
import { EditingDomain, SetCommand } from "@emf-sapwood/edit";

// 1. Load a metamodel from its .ecore file and register its package.
const set = new ResourceSet();
const ecore = set.createResource("library.ecore");
loadXmi(ecore, readFileSync(process.argv[2] ?? "library.ecore"));
const library = ecore.contents.get(0) as EPackage;
set.packageRegistry.register(library);

// 2. Create a model reflectively, with EMF's semantics.
const Library = library.getEClassifier("Library") as EClass;
const Shelf = library.getEClassifier("Shelf") as EClass;
const Book = library.getEClassifier("Book") as EClass;
const lib = create(Library);
const shelf = create(Shelf);
const book = create(Book);
book.eSet("title", "Dune");
(lib.eGet("shelves") as EList<EObject>).add(shelf);
(shelf.eGet("books") as EList<EObject>).add(book); // containment, and its opposite: book.shelf is now shelf

const model = set.createResource("mem:/library.xmi");
model.contents.add(lib);

// 3. Save it as Java EMF would, in XMI or emfjson.
console.log(saveXmi(model));
console.log(JSON.stringify(saveEmfJson(model)));

// 4. Edit through commands, with undo and redo.
const domain = new EditingDomain(set);
domain.execute(new SetCommand(domain, book, Book.getEStructuralFeature("title")!, "Children of Dune"));
domain.commandStack.undo();
console.log(book.eGet("title")); // "Dune"
