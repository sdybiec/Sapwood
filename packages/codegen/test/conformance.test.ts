import { describe, expect, it } from "vitest";
import { create } from "@sapwood/core";
import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import { BookImpl, LibraryFactory, LibraryPackage, libraryPackage, NamedImpl } from "./generated/library/index.js";

// The scenarios recorded on Java EMF for the library metamodel, run against the generated
// classes: generated objects must behave exactly as dynamic ones (docs/decisions/0025).
defineConformanceTests(null, {}, { metamodels: { "metamodels/library.ecore": libraryPackage }, label: "generated classes" });

describe("generated classes in the scenarios", () => {
  it("are what create builds for the package's classes", () => {
    const book = create(LibraryPackage.BOOK);
    expect(book).toBeInstanceOf(BookImpl);
    expect(book).toBeInstanceOf(NamedImpl);
    expect(LibraryFactory.createBook()).toBeInstanceOf(BookImpl);
  });
});

describe("typed reflective calls", () => {
  it("type eGet and eSet by feature ID", () => {
    const book = LibraryFactory.createBook();
    book.eSet(LibraryPackage.BOOK__TITLE, "Dune");
    book.eSet(LibraryPackage.BOOK__PAGES, 412);
    const title: string | null = book.eGet(LibraryPackage.BOOK__TITLE);
    const pages: number = book.eGet(LibraryPackage.BOOK__PAGES);
    const label: string | null = book.eGet(LibraryPackage.BOOK__LABEL);
    expect([title, pages, label, book.title]).toEqual(["Dune", 412, null, "Dune"]);
    // A name or an ID the class does not type still works, untyped.
    expect(book.eGet("title")).toBe("Dune");
  });
});
