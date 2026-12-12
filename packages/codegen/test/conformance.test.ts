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
