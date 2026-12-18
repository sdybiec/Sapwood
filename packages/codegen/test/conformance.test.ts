import { describe, expect, it } from "vitest";
import { create } from "@emf-sapwood/core";
import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import { xmiSteps } from "../../xmi/test/xmi-steps.js";
import { BookImpl, LibraryFactory, LibraryPackage, libraryPackage, NamedImpl } from "./generated/library/index.js";
import { ShapesFactory, ShapesOperations, shapesPackage } from "./generated/shapes/index.js";
import { inner, outerPackage, OuterFactory } from "./generated/nested/index.js";
import { common, GadgetImpl, ShopFactory, ShopPackage, shopPackage } from "./generated/split/index.js";

// The scenarios recorded on Java EMF for the library metamodel, run against the generated
// classes: generated objects must behave exactly as dynamic ones (docs/decisions/0025).
const generated = {
  metamodels: {
    "metamodels/library.ecore": libraryPackage,
    "metamodels/shapes.ecore": shapesPackage,
    "metamodels/nested.ecore": outerPackage,
    "metamodels/split/shop.ecore": shopPackage,
  },
  label: "generated classes",
};
defineConformanceTests(null, {}, generated);
// The XMI scenarios too: generated objects must read and write the same documents.
defineConformanceTests("xmi", xmiSteps, generated);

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

describe("operations of generated classes", () => {
  it("run the hand-written body, through the method and through eInvoke", () => {
    const disc = ShapesFactory.createDisc();
    disc.size = 2;
    expect(disc.area()).toBeCloseTo(Math.PI * 4);
    // An inherited operation runs the body of the most specific override.
    expect(disc.eInvoke(ShapesOperations.SHAPE__AREA)).toBeCloseTo(Math.PI * 4);
    expect(disc.eInvoke(ShapesOperations.CIRCLE__AREA)).toBeCloseTo(Math.PI * 4);
    // grow(EInt) does not override Circle's grow(EDouble): it is an overload, named grow_2.
    expect(disc.eInvoke(ShapesOperations.DISC__GROW_2, [1])).toBeNull();
    expect(disc.size).toBe(3);
  });

  it("leave a stub body unsupported, as an operation without behavior", () => {
    const disc = ShapesFactory.createDisc();
    expect(() => disc.eInvoke(ShapesOperations.CIRCLE__GROW, [1])).toThrow(expect.objectContaining({ kind: "Unsupported" }));
    expect(() => ShapesFactory.createBadge().area()).toThrow(expect.objectContaining({ kind: "Unsupported" }));
  });
});

describe("nested packages", () => {
  it("generate classes that create builds, across packages", () => {
    const holder = OuterFactory.createHolder();
    const deep = inner.deep.DeepFactory.createDeep();
    expect(deep).toBeInstanceOf(inner.LeafImpl);
    holder.items.add(deep);
    deep.name = "d";
    deep.mode = inner.Mode.OFF;
    expect(holder.items.get(0)?.name).toBe("d");
    expect(create(inner.InnerPackage.LEAF)).toBeInstanceOf(inner.LeafImpl);
  });
});

describe("classes that extend classes of another of the model's packages", () => {
  it("are generated on the other package's generated classes", () => {
    const gadget = ShopFactory.createGadget();
    expect(gadget).toBeInstanceOf(GadgetImpl);
    expect(gadget).toBeInstanceOf(common.NamedImpl);
    gadget.name = "Lamp";
    gadget.price = 19.5;
    gadget.watts = 40;
    const tag = common.CommonFactory.createTag();
    tag.label = "light";
    gadget.tags.add(tag);
    expect([gadget.name, gadget.price, gadget.watts, gadget.tags.get(0)?.label]).toEqual(["Lamp", 19.5, 40, "light"]);
    expect(create(common.CommonPackage.TAG)).toBeInstanceOf(common.TagImpl);
  });

  it("type eGet by the feature IDs of the object's own class", () => {
    const gadget = ShopFactory.createGadget();
    gadget.name = "Lamp";
    gadget.price = 2;
    const name: string | null = gadget.eGet(ShopPackage.GADGET__NAME);
    const price: number = gadget.eGet(ShopPackage.GADGET__PRICE);
    expect([name, price]).toEqual(["Lamp", 2]);
    // Priced is mixed in: its feature ID 0 names price in Priced but name in Gadget, so Priced
    // has no overload typed by it, and a feature ID reads the object's own class's feature.
    expect(common.CommonPackage.PRICED__PRICE).toBe(0);
    expect(gadget.eGet(common.CommonPackage.PRICED__PRICE)).toBe("Lamp");
    expect(gadget.eGet(common.CommonFeatures.PRICED__PRICE)).toBe(2);
  });
});
