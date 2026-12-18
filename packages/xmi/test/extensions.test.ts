import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { create, globalRegistry, PackageRegistry, ResourceSet, type EClass, type EObject, type Resource } from "@emf-sapwood/core";
import { loadTree, type TreeNode } from "../../core/test/conformance/tree.js";
import { loadXmi, saveXmi, xmiExtensions, XMI_NS_URI } from "../src/index.js";

// What Java EMF keeps of `xmi:Extension` and how it writes it again is recorded in
// `xmi/load-extensions` and `xmi/extensions-follow-objects`. These tests cover the API (ADR 0026).

const path = fileURLToPath(new URL("../../../conformance/metamodels/catalog.json", import.meta.url));
const catalog = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));

const NS = 'xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:catalog="http://sapwood.example/conformance/catalog/1.0.0"';

function resource(): Resource {
  const set = new ResourceSet();
  set.packageRegistry.register(catalog);
  return set.createResource("mem:/r.xmi");
}

describe("xmiExtensions", () => {
  it("holds what a load read, by object, as a tree with namespace URIs", () => {
    const r = resource();
    loadXmi(r, `<catalog:Box ${NS}><xmi:Extension extender="t"><p:a xmlns:p="urn:p" k="v">x<?go now?></p:a></xmi:Extension></catalog:Box>`);
    const box = r.contents.get(0);
    expect(xmiExtensions(r).get(box)).toEqual([
      {
        kind: "element",
        namespace: XMI_NS_URI,
        name: "Extension",
        attributes: [{ namespace: null, name: "extender", value: "t" }],
        children: [
          {
            kind: "element",
            namespace: "urn:p",
            name: "a",
            attributes: [{ namespace: null, name: "k", value: "v" }],
            children: [
              { kind: "text", text: "x" },
              { kind: "instruction", target: "go", data: "now" },
            ],
          },
        ],
      },
    ]);
  });

  it("writes extensions added through the map", () => {
    const r = resource();
    const box: EObject = create(catalog.getEClassifier("Box") as EClass);
    r.contents.add(box);
    xmiExtensions(r).set(box, [
      { kind: "element", namespace: XMI_NS_URI, name: "Extension", attributes: [], children: [{ kind: "element", namespace: "http://ex.org/tool", name: "t", attributes: [], children: [] }] },
    ]);
    expect(saveXmi(r)).toBe(
      '<?xml version="1.0" encoding="ASCII"?>\n' +
        `<catalog:Box ${NS} xmlns:tool="http://ex.org/tool">\n` +
        "  <xmi:Extension><tool:t/></xmi:Extension>\n" +
        "</catalog:Box>\n",
    );
  });

  it("starts afresh with each load", () => {
    const r = resource();
    loadXmi(r, `<catalog:Box ${NS}><xmi:Extension/></catalog:Box>`);
    const before = xmiExtensions(r);
    r.unload();
    loadXmi(r, `<catalog:Box ${NS}/>`);
    expect(xmiExtensions(r)).not.toBe(before);
    expect(xmiExtensions(r).size).toBe(0);
  });
});
