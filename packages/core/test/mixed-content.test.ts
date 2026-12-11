import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  createCDATAEntry,
  createCommentEntry,
  createFeatureMapEntry,
  createTextEntry,
  globalRegistry,
  MixedContent,
  PackageRegistry,
  SapwoodError,
  type EClass,
  type EList,
  type EObject,
  type EStructuralFeature,
  type FeatureMap,
} from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// What Java EMF does with mixed content is recorded in `featuremaps/mixed-*`. These tests cover
// what is Sapwood's own: the typed access, and the cases it refuses where Java EMF's behavior is
// not worth reproducing (docs/decisions/0019).

const path = fileURLToPath(new URL("../../../conformance/metamodels/mixed.json", import.meta.url));
const mixed = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const eClass = (name: string): EClass => mixed.getEClassifier(name) as EClass;
const feature = (owner: string, name: string): EStructuralFeature => eClass(owner).getEStructuralFeature(name) as EStructuralFeature;
const mapOf = (object: EObject): FeatureMap => object.eGet("mixed") as FeatureMap;

function kindOf(action: () => unknown): string | null {
  try {
    action();
    return null;
  } catch (e) {
    return e instanceof SapwoodError ? e.kind : String(e);
  }
}

describe("mixed content", () => {
  it("knows which classes hold mixed content", () => {
    expect(eClass("Para").eMixedFeature).toBe(feature("Para", "mixed"));
    expect(eClass("Para").eGroupOf(feature("Para", "bold"))).toBe(feature("Para", "mixed"));
    expect(eClass("Para").eGroupOf(feature("Para", "see"))).toBe(feature("Para", "mixed"));
    // Features of the class that are not its elements are stored on their own.
    expect(eClass("Para").eGroupOf(feature("Para", "lang"))).toBeNull();
    expect(eClass("Para").eGroupOf(feature("Para", "plain"))).toBeNull();
    // The kind is the class's own: not a class without it, and not a subclass.
    expect(eClass("Loose").eMixedFeature).toBeNull();
    expect(eClass("Loose").eGroupOf(feature("Loose", "bold"))).toBeNull();
    expect(eClass("Sub").eMixedFeature).toBeNull();
    expect(eClass("Span").eMixedFeature).toBeNull();
  });

  it("gives text, comments and CDATA features of their own", () => {
    expect([MixedContent.text.name, MixedContent.comment.name, MixedContent.cDATA.name]).toEqual(["text", "comment", "cDATA"]);
    expect(MixedContent.text.eContainingClass).toBeNull();
    expect(MixedContent.text.many).toBe(false);
    expect(createTextEntry("a")).toEqual(createFeatureMapEntry(MixedContent.text, "a"));
    expect(createCommentEntry("b").eStructuralFeature).toBe(MixedContent.comment);
    expect(createCDATAEntry("c").eStructuralFeature).toBe(MixedContent.cDATA);
    // The features are shared by every model and cannot be changed.
    expect(kindOf(() => MixedContent.text.eSet("name", "other"))).toBe("Unsupported");
  });

  it("keeps text between the elements, in order", () => {
    const para = create(eClass("Para"));
    const span = create(eClass("Span"));
    const map = mapOf(para);
    map.add(createTextEntry("Hello "));
    (para.eGet("bold") as EList<EObject>).add(span);
    map.add(createCommentEntry("note"));
    map.add(createTextEntry("Hello "));
    expect(map.toArray().map((entry) => entry.eStructuralFeature.name)).toEqual(["text", "bold", "comment", "text"]);
    expect(span.eContainer()).toBe(para);
    expect(map.indexOf(createTextEntry("Hello "))).toBe(0);
    expect(para.eContents()).toEqual([span]);
  });

  it("refuses text where there is no mixed content", () => {
    // Java EMF throws a RuntimeException in each of these.
    expect(kindOf(() => mapOf(create(eClass("Loose"))).add(createTextEntry("a")))).toBe("IllegalArgument");
    expect(kindOf(() => mapOf(create(eClass("Sub"))).add(createCommentEntry("a")))).toBe("IllegalArgument");
    const map = mapOf(create(eClass("Para")));
    expect(kindOf(() => map.add(createFeatureMapEntry(MixedContent.text, 1)))).toBe("WrongType");
    expect(kindOf(() => map.add(createFeatureMapEntry(MixedContent.text, null)))).toBe("WrongType");
    expect(kindOf(() => map.list(MixedContent.text))).toBe("IllegalArgument");
    expect(map.size).toBe(0);
  });

  it("refuses to turn one kind of text into another in place", () => {
    const map = mapOf(create(eClass("Para")));
    map.add(createTextEntry("a"));
    // Java EMF reports this as a change of the text to the comment's value.
    expect(kindOf(() => map.set(0, createCommentEntry("b")))).toBe("Unsupported");
    expect(map.set(0, createTextEntry("c")).value).toBe("a");
    expect(map.get(0).value).toBe("c");
  });
});
