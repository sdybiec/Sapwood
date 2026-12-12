import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { create, globalRegistry, PackageRegistry, SapwoodError, type EClass } from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// Reflective calls take a feature's ID in the object's class, its index in
// `eAllStructuralFeatures`, as generated packages number features (docs/decisions/0025).

const path = fileURLToPath(new URL("../../../conformance/metamodels/library.json", import.meta.url));
const library = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const Book = library.getEClassifier("Book") as EClass;
const id = (name: string): number => Book.eAllStructuralFeatures.findIndex((f) => f.name === name);

function kindOf(action: () => unknown): string {
  try {
    action();
  } catch (e) {
    return e instanceof SapwoodError ? e.kind : String(e);
  }
  return "none";
}

describe("feature IDs in reflective calls", () => {
  it("name the same feature as the feature object and its name", () => {
    const book = create(Book);
    book.eSet(id("title"), "Dune");
    expect(book.eGet("title")).toBe("Dune");
    expect(book.eGet(id("title"))).toBe("Dune");
    expect(book.eIsSet(id("title"))).toBe(true);
    book.eUnset(id("title"));
    expect(book.eIsSet("title")).toBe(false);
  });

  it("refuse an ID the class does not have", () => {
    const book = create(Book);
    expect(kindOf(() => book.eGet(Book.eAllStructuralFeatures.length))).toBe("IllegalArgument");
    expect(kindOf(() => book.eGet(-1))).toBe("IllegalArgument");
    expect(kindOf(() => book.eSet(1.5, "x"))).toBe("IllegalArgument");
  });
});
