import { describe, expect, it } from "vitest";
import { createAjv } from "@jsonforms/core";
import { create, Decimal, ResourceSet, SapwoodError, type EEnum, type EList, type EObject } from "@emf-sapwood/core";
import { EditingDomain } from "@emf-sapwood/edit";
import { applyFormData, formData, jsonSchema, uiSchema, type FormData } from "../src/index.js";
import { libraryPackage } from "./library.js";

function sample() {
  const lib = libraryPackage();
  const library = create(lib.library);
  library.eSet("name", "Central");
  library.eSet("kind", (lib.pkg.getEClassifier("Kind") as EEnum).getEEnumLiteral("PRIVATE"));
  library.eSet("visitors", 9007199254740993n);
  library.eSet("budget", Decimal.parse("1200.50"));
  library.eSet("floors", 3);
  const book = create(lib.book);
  book.eSet("title", "Dune");
  (book.eGet("tags") as EList<string>).add("sf");
  (library.eGet("books") as EList<EObject>).add(book);
  const set = new ResourceSet();
  set.createResource("mem:/library.json").contents.add(library);
  return { lib, library, book, set };
}

describe("jsonSchema", () => {
  it("describes the features a form shows, in order, with types JSON can hold exactly", () => {
    const { lib } = sample();
    const schema = jsonSchema(lib.library);
    expect(Object.keys(schema.properties ?? {})).toEqual([
      "name", "kind", "open", "floors", "rating", "visitors", "budget", "code", "address", "books",
    ]);
    expect(schema).toMatchObject({
      type: "object",
      title: "Library",
      description: "A collection of books.",
      required: ["name"],
      properties: {
        name: { type: "string", description: "What the library is called." },
        kind: { type: "string", enum: ["public", "private"] },
        open: { type: "boolean" },
        floors: { type: "integer", minimum: -(2 ** 31), maximum: 2 ** 31 - 1 },
        rating: { type: "number" },
        visitors: { type: "string", pattern: "^[+-]?[0-9]+$" },
        budget: { type: "string" },
        code: { type: "string", readOnly: true },
        address: { type: "object", properties: { city: { type: "string" } } },
        books: { type: "array", items: { type: "object", title: "Book" } },
      },
    });
    // A book contains books: described once, under definitions.
    expect(schema.properties?.books?.items?.properties?.parts).toEqual({ type: "array", items: { $ref: "#/definitions/lib.Book" } });
    expect(schema.definitions?.["lib.Book"]?.properties?.parts).toEqual({ type: "array", items: { $ref: "#/definitions/lib.Book" } });
    expect(createAjv().validateSchema(schema)).toBe(true);
  });

  it("lays the controls out in the class's order", () => {
    const { lib } = sample();
    expect(uiSchema(lib.book)).toEqual({
      type: "VerticalLayout",
      elements: ["title", "pages", "tags", "parts"].map((name) => ({ type: "Control", scope: `#/properties/${name}` })),
    });
  });
});

describe("formData", () => {
  it("gives the set values, exactly, and passes JSON Forms' validation", () => {
    const { lib, library } = sample();
    const data = formData(library);
    expect(data).toEqual({
      name: "Central",
      kind: "private",
      floors: 3,
      visitors: "9007199254740993",
      budget: "1200.50",
      books: [{ title: "Dune", tags: ["sf"], parts: [] }],
    });
    const validate = createAjv().compile(jsonSchema(lib.library));
    expect(validate(data), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...data, visitors: "12x" })).toBe(false);
  });
});

describe("applyFormData", () => {
  it("changes only what differs, as one command an Undo takes back", () => {
    const { library, book, set } = sample();
    const domain = new EditingDomain(set);
    const before = formData(library);
    expect(applyFormData(library, before, domain)).toBe(false);
    expect(domain.commandStack.canUndo()).toBe(false);

    const data: FormData = {
      ...before,
      name: "Main",
      open: true,
      visitors: "9007199254740995",
      budget: "1200.5",
      address: { city: "Lyon" },
      books: [{ title: "Dune", tags: ["sf", "classic"], parts: [] }, { title: "Emma", pages: 400 }],
    };
    delete data.floors;
    expect(applyFormData(library, data, domain, { label: "Edit library" })).toBe(true);
    expect(library.eGet("name")).toBe("Main");
    expect(library.eGet("open")).toBe(true);
    expect(library.eIsSet("floors")).toBe(false);
    expect(library.eGet("visitors")).toBe(9007199254740995n);
    expect((library.eGet("budget") as Decimal).toString()).toBe("1200.5");
    expect((library.eGet("address") as EObject).eGet("city")).toBe("Lyon");
    const books = (library.eGet("books") as EList<EObject>).toArray();
    expect(books[0]).toBe(book);
    expect((book.eGet("tags") as EList<string>).toArray()).toEqual(["sf", "classic"]);
    expect(books[1]?.eGet("pages")).toBe(400);
    expect(formData(library)).toEqual({
      ...data,
      books: [{ title: "Dune", tags: ["sf", "classic"], parts: [] }, { title: "Emma", pages: 400, tags: [], parts: [] }],
    });

    expect(domain.commandStack.undoCommand?.label).toBe("Edit library");
    domain.commandStack.undo();
    expect(formData(library)).toEqual(before);
    domain.commandStack.redo();
    expect(library.eGet("name")).toBe("Main");
  });

  it("removes list elements the data leaves out, and works without a domain", () => {
    const { library } = sample();
    expect(applyFormData(library, { ...formData(library), books: [] })).toBe(true);
    expect((library.eGet("books") as EList<EObject>).size).toBe(0);
  });

  it("never changes a read-only feature, and refuses a value the model cannot hold before changing anything", () => {
    const { library } = sample();
    const before = formData(library);
    expect(applyFormData(library, { ...before, code: "X" })).toBe(false);
    expect(() => applyFormData(library, { ...before, name: "New", floors: 2.5 })).toThrow(SapwoodError);
    expect(() => applyFormData(library, { ...before, kind: "secret" })).toThrow(SapwoodError);
    expect(() => applyFormData(library, { ...before, visitors: "many" })).toThrow(SapwoodError);
    expect(formData(library)).toEqual(before);
  });
});
