import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  globalRegistry,
  Decimal,
  loadEmfJson,
  PackageRegistry,
  parseEmfJson,
  ResourceSet,
  saveEmfJson,
  SapwoodError,
  stringifyEmfJson,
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
    expect(pick.eProxyURI()?.toString()).toBe("mem:/a.json#//@items.9");
  });

  it("gives a proxy without a class the reference's type", () => {
    const r = resource();
    loadEmfJson(r, { eClass: `${NS}Box`, notes: [{ $ref: "b.json#/" }] });
    const note = (r.contents.get(0).eGet("notes") as EList<EObject>).get(0);
    expect(note.eClass().name).toBe("Note");
    expect(note.eProxyURI()?.toString()).toBe("mem:/b.json#/");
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

describe("emfjson attribute values, where emfjson-jackson does not read back what it writes", () => {
  const sample = (r: Resource): EObject => r.contents.get(0);
  const literal = (name: string): EObject =>
    (catalog.getEClassifier("Level") as unknown as { eLiterals: EList<EObject> }).eLiterals
      .toArray()
      .find((l) => l.eGet("name") === name) as EObject;

  it("reads a byte array from the hex text it is written as", () => {
    const r = resource();
    loadEmfJson(r, { eClass: `${NS}Sample`, data: "00FF10" });
    expect(sample(r).eGet("data")).toEqual(Uint8Array.from([0, 255, 16]));
    expect(saveEmfJson(r)).toEqual({ eClass: `${NS}Sample`, data: "00FF10" });
  });

  it("writes an enum list as literals, the form emfjson-jackson reads", () => {
    const r = resource();
    const s = create(catalog.getEClassifier("Sample") as EClass);
    r.contents.add(s);
    (s.eGet("levels") as EList<EObject>).addAll([literal("MID"), literal("HIGH")]);
    expect(saveEmfJson(r)).toEqual({ eClass: `${NS}Sample`, levels: ["MID", "high!"] });
  });

  it("reads an enum list written as references to the literals, the form emfjson-jackson writes", () => {
    const r = resource();
    const ref = (name: string): JsonValue => ({
      eClass: "http://www.eclipse.org/emf/2002/Ecore#//EEnumLiteral",
      $ref: `${NS}Level/${name}`,
    });
    loadEmfJson(r, { eClass: `${NS}Sample`, levels: [ref("MID"), ref("HIGH")] });
    expect((sample(r).eGet("levels") as EList<EObject>).toArray()).toEqual([literal("MID"), literal("HIGH")]);
  });

  it("keeps a long beyond the range of a JavaScript number", () => {
    const r = resource();
    loadEmfJson(r, { eClass: `${NS}Sample`, big: "9223372036854775807", huge: 12345678901234567890123n });
    expect(sample(r).eGet("big")).toBe(9223372036854775807n);
    expect(stringifyEmfJson(saveEmfJson(r))).toBe(
      `{"eClass":"${NS}Sample","big":9223372036854775807,"huge":12345678901234567890123}`,
    );
  });

  it("writes and reads a date as UTC, whatever the machine's time zone", () => {
    const r = resource();
    loadEmfJson(r, { eClass: `${NS}Sample`, when: "2020-09-13T12:26:40" });
    expect((sample(r).eGet("when") as Date).getTime()).toBe(1600000000000);
    expect(saveEmfJson(r)).toEqual({ eClass: `${NS}Sample`, when: "2020-09-13T12:26:40" });
  });

  const refused: [string, JsonValue][] = [
    ["a fraction for an integer", { count: 1.5 }],
    ["text for a number", { ratio: "many" }],
    ["a number for a boolean", { flag: 1 }],
    ["odd hex for a byte array", { data: "0F1" }],
  ];
  for (const [name, body] of refused) {
    it(`refuses ${name}`, () => {
      expect(kindOf(() => loadEmfJson(resource(), { eClass: `${NS}Sample`, ...(body as object) }))).toBe("IllegalArgument");
    });
  }
});

describe("URI helpers", () => {
  it("resolves a reference against a base", () => {
    expect(resolveURI("dir/b.json", "mem:/a.json")).toBe("mem:/dir/b.json");
    expect(resolveURI("../a.json", "mem:/dir/b.json")).toBe("mem:/a.json");
    // A `..` above the root is kept, as Java EMF keeps it (conformance/scenarios/uri/resolve).
    expect(resolveURI("../up.json", "mem:/a.json")).toBe("mem:/../up.json");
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

describe("exact numbers", () => {
  // The traces hold documents as plain JSON, where a number is a double; these tests check the
  // digits a document keeps for EBigDecimal and EFloat (emfjson/load-decimals, emfjson/save-decimals).
  const root = (name: string): string => fileURLToPath(new URL(`../../../conformance/${name}`, import.meta.url));
  const measures = loadTree(JSON.parse(readFileSync(root("metamodels/measures.json"), "utf8")) as TreeNode, new PackageRegistry(globalRegistry));

  it("writes back every digit of a decimal it read, and a float as its shortest text", () => {
    const set = new ResourceSet();
    set.packageRegistry.register(measures);
    const resource = set.createResource("mem:/m.json");
    loadEmfJson(resource, parseEmfJson(readFileSync(root("fixtures/emfjson/measures.json"), "utf8")));
    const measure = resource.contents.get(0) as EObject;
    expect(measure.eGet("amount")).toEqual(Decimal.parse("1.10"));
    const text = stringifyEmfJson(saveEmfJson(resource));
    expect(text).toContain('"amount":1.10');
    expect(text).toContain('"amounts":[0.1000000000000000055511151231257827021181583404541015625,12345678901234567890.123456789,1E+400,0.00,7]');
    expect(text).toContain('"part":1.1');
    expect(text).toContain('"parts":[0.1,16777216,"Infinity"]');
    expect(text).toContain('"ratio":0.1');
  });

  it("reads a decimal JSON.parse already turned into a number from its shortest text", () => {
    const set = new ResourceSet();
    set.packageRegistry.register(measures);
    const resource = set.createResource("mem:/n.json");
    loadEmfJson(resource, JSON.parse('{"eClass":"http://sapwood.example/conformance/measures/1.0.0#//Measure","amount":1.10,"amounts":[1e21]}') as JsonValue);
    const measure = resource.contents.get(0) as EObject;
    expect(String(measure.eGet("amount"))).toBe("1.1");
    expect((measure.eGet("amounts") as EList<Decimal>).toArray().map(String)).toEqual(["1E+21"]);
  });
});
