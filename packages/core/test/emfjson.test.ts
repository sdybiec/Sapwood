import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  globalRegistry,
  loadEmfJson,
  PackageRegistry,
  ResourceSet,
  saveEmfJson,
  SapwoodError,
  type EClass,
  type EList,
  type EObject,
  type JsonValue,
  type Resource,
} from "../src/index.js";
import { relativizeURI, resolveURI } from "../src/uri.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// The recorded behavior is covered by the conformance suite's emfjson scenarios. These tests
// cover what Sapwood decides on its own, where emfjson-jackson's behavior is not pinned;
// see docs/decisions/0006.

const path = fileURLToPath(new URL("../../../conformance/metamodels/catalog.json", import.meta.url));
const catalog = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const NS = "http://sapwood.example/conformance/catalog/1.0.0#//";

function resource(uri = "mem:/a.json"): Resource {
  const set = new ResourceSet();
  set.packageRegistry.register(catalog);
  return set.createResource(uri);
}

function kindOf(action: () => void): string {
  try {
    action();
  } catch (e) {
    return e instanceof SapwoodError ? e.kind : String(e);
  }
  return "no error";
}

describe("emfjson reader, where Sapwood is stricter than emfjson-jackson", () => {
  const rejected: [string, JsonValue][] = [
    ["a root without a class", { size: 3 }],
    ["an unknown class", { eClass: `${NS}Nope` }],
    ["a class in an unknown package", { eClass: "http://unknown.example/x#//Box" }],
    ["an abstract contained object without a class", { eClass: `${NS}Box`, main: { name: "n" } }],
    ["a document that is not an object or array", "text"],
    ["one object where a list is expected", { eClass: `${NS}Box`, items: { eClass: `${NS}Note` } }],
    ["null in a list", { eClass: `${NS}Box`, items: [null] }],
  ];
  for (const [name, document] of rejected) {
    it(`rejects ${name}`, () => {
      const r = resource();
      expect(kindOf(() => loadEmfJson(r, document))).toBe("IllegalArgument");
      expect(r.contents.size).toBe(0);
      expect(r.isLoaded).toBe(true);
    });
  }

  it("rejects an object without $ref in a plain reference, after the roots are in the resource", () => {
    const r = resource();
    expect(kindOf(() => loadEmfJson(r, { eClass: `${NS}Box`, pick: { eClass: `${NS}Note` } }))).toBe("IllegalArgument");
    expect(r.contents.size).toBe(1);
  });

  it("skips a property the class has no persisted feature for and reports it", () => {
    const r = resource();
    loadEmfJson(r, { eClass: `${NS}Box`, bogus: 1, cache: "c", size: 3 });
    expect(r.contents.get(0).eGet("size")).toBe(3);
    expect(r.contents.get(0).eIsSet("cache")).toBe(false);
    expect(r.errors.map((e) => e.message)).toEqual([
      "unknown feature 'bogus' for class 'Box'",
      "unknown feature 'cache' for class 'Box'",
    ]);
  });

  it("turns a fragment that names nothing into a proxy with an absolute URI", () => {
    const r = resource();
    loadEmfJson(r, { eClass: `${NS}Box`, pick: { eClass: `${NS}Note`, $ref: "//@items.9" } });
    const pick = r.contents.get(0).eGet("pick") as EObject;
    expect(pick.eProxyURI()).toBe("mem:/a.json#//@items.9");
  });

  it("gives a proxy without a class the reference's type", () => {
    const r = resource();
    loadEmfJson(r, { eClass: `${NS}Box`, notes: [{ $ref: "b.json#/" }] });
    const note = (r.contents.get(0).eGet("notes") as EList<EObject>).get(0);
    expect(note.eClass().name).toBe("Note");
    expect(note.eProxyURI()).toBe("mem:/b.json#/");
  });
});

describe("emfjson writer", () => {
  it("writes a proxy that points into another resource without resolving it", () => {
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    const a = set.createResource("mem:/dir/a.json");
    const b = set.createResource("mem:/b.json");
    const note = create(catalog.getEClassifier("Note") as EClass);
    b.contents.add(note);
    loadEmfJson(a, { eClass: `${NS}Box`, pick: { eClass: `${NS}Note`, $ref: "../b.json#/" } });
    const box = a.contents.get(0);
    expect(saveEmfJson(a)).toEqual({ eClass: `${NS}Box`, pick: { eClass: `${NS}Note`, $ref: "../b.json#/" } });
    expect((box.eGet("pick") as EObject).eIsProxy()).toBe(true);
  });
});

describe("URI helpers", () => {
  it("resolves a reference against a base", () => {
    expect(resolveURI("dir/b.json", "mem:/a.json")).toBe("mem:/dir/b.json");
    expect(resolveURI("../a.json", "mem:/dir/b.json")).toBe("mem:/a.json");
    expect(resolveURI("../up.json", "mem:/a.json")).toBe("mem:/up.json");
    expect(resolveURI("other:/c.json", "mem:/a.json")).toBe("other:/c.json");
    expect(resolveURI("/x/y.json", "http://host/a/b.json")).toBe("http://host/x/y.json");
    expect(resolveURI("", "mem:/a.json")).toBe("mem:/a.json");
  });

  it("makes a URI relative to a base with the same scheme and authority", () => {
    expect(relativizeURI("mem:/dir/b.json", "mem:/a.json")).toBe("dir/b.json");
    expect(relativizeURI("mem:/a.json", "mem:/dir/b.json")).toBe("../a.json");
    expect(relativizeURI("mem:/deep/er/y.json", "mem:/dir/b.json")).toBe("../deep/er/y.json");
    expect(relativizeURI("mem:/x.json", "mem:/a.json")).toBe("x.json");
    expect(relativizeURI("other:/c.json", "mem:/a.json")).toBe("other:/c.json");
    expect(relativizeURI("http://one/a.json", "http://two/b.json")).toBe("http://one/a.json");
  });
});
