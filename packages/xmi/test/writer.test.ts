import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  globalRegistry,
  MemoryURIHandler,
  PackageRegistry,
  ResourceSet,
  SapwoodError,
  URI,
  type EClass,
} from "@sapwood/core";
import { loadTree, type TreeNode } from "../../core/test/conformance/tree.js";
import { saveXmi, xmiFormat } from "../src/index.js";

// What the writer puts in a document is recorded on Java EMF, in the `xmi` scenarios. These tests
// cover what is Sapwood's own: the format in a resource set's registry, and reading not being there.

const path = fileURLToPath(new URL("../../../conformance/metamodels/catalog.json", import.meta.url));
const catalog = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const eClass = (name: string): EClass => catalog.getEClassifier(name) as EClass;

describe("xmiFormat", () => {
  it("writes through a resource set's format registry, one byte for each character", async () => {
    const store = new MemoryURIHandler();
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    set.uriConverter.handlers.push(store);
    set.resourceFormats.register("xmi", xmiFormat);
    const resource = set.createResource("mem:/a.xmi");
    const note = create(eClass("Note"));
    note.eSet(eClass("Note").getEStructuralFeature("text")!, "café");
    resource.contents.add(note);

    await resource.save();

    const bytes = await store.read(URI.createURI("mem:/a.xmi"));
    const text = new TextDecoder().decode(bytes.contents);
    expect(text).toBe(saveXmi(resource));
    expect(text).toContain('text="caf&#xe9;"');
    expect(text.startsWith('<?xml version="1.0" encoding="ASCII"?>\n')).toBe(true);
  });

  it("refuses to read", () => {
    const resource = new ResourceSet().createResource("mem:/b.xmi");
    expect(() => xmiFormat.read(resource, new Uint8Array())).toThrow(SapwoodError);
  });
});
