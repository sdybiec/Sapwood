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
import { createXmiFormat, saveXmi, xmiFormat } from "../src/index.js";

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

  it("stores UTF-8 when the options ask for it", async () => {
    const store = new MemoryURIHandler();
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    set.uriConverter.handlers.push(store);
    set.resourceFormats.register("xmi", createXmiFormat({ encoding: "UTF-8" }));
    const resource = set.createResource("mem:/u.xmi");
    const note = create(eClass("Note"));
    note.eSet(eClass("Note").getEStructuralFeature("text")!, "caf\u00e9 \u{1f600}");
    resource.contents.add(note);

    await resource.save();

    const bytes = (await store.read(URI.createURI("mem:/u.xmi"))).contents;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    expect(text).toBe(saveXmi(resource, { encoding: "UTF-8" }));
    expect(text).toContain('text="caf\u00e9 \u{1f600}"');
    expect(bytes.length).toBeGreaterThan(text.length);
  });

  it("refuses to read", () => {
    const resource = new ResourceSet().createResource("mem:/b.xmi");
    expect(() => xmiFormat.read(resource, new Uint8Array())).toThrow(SapwoodError);
  });
});

// Where Sapwood refuses what Java EMF does badly or what is not recorded (docs/decisions/0015).
describe("saveXmi options Sapwood refuses", () => {
  const kindOf = (action: () => unknown): string => {
    try {
      action();
    } catch (e) {
      return e instanceof SapwoodError ? e.kind : String(e);
    }
    return "no error";
  };
  const resource = (text: string) => {
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    const made = set.createResource("mem:/r.xmi");
    const note = create(eClass("Note"));
    note.eSet(eClass("Note").getEStructuralFeature("text")!, text);
    made.contents.add(note);
    return made;
  };

  it("refuses an encoding it cannot write without losing characters", () => {
    expect(kindOf(() => saveXmi(resource("x"), { encoding: "Cp1252" }))).toBe("IllegalArgument");
    expect(kindOf(() => createXmiFormat({ encoding: "UTF-16" }))).toBe("Unsupported");
  });

  it("refuses a line width for unformatted output", () => {
    expect(kindOf(() => saveXmi(resource("x"), { formatted: false, lineWidth: 80 }))).toBe("Unsupported");
  });

  it("refuses half of a surrogate pair, in any encoding", () => {
    expect(kindOf(() => saveXmi(resource("a\ud800b"), { encoding: "UTF-8" }))).toBe("IllegalArgument");
    expect(kindOf(() => saveXmi(resource("a\ud800b")))).toBe("IllegalArgument");
  });

  it("leaves the resource's diagnostics alone when the options are wrong", () => {
    const made = resource("x");
    const before = made.errors.length;
    expect(kindOf(() => saveXmi(made, { xmlVersion: "2.0" as "1.0" }))).toBe("IllegalArgument");
    expect(made.errors.length).toBe(before);
  });
});

describe("saveXmi with schemaLocation", () => {
  it("writes nothing for a package that is stored nowhere, and escapes a location that needs it", () => {
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    const resource = set.createResource("mem:/a.xmi");
    resource.contents.add(create(eClass("Note")));
    expect(saveXmi(resource, { schemaLocation: true })).not.toContain("schemaLocation");

    // Java EMF writes such a location raw, which is not XML; Sapwood escapes it.
    const stored = new ResourceSet().createResource("mem:/m&<x>.ecore");
    stored.contents.add(catalog);
    try {
      expect(saveXmi(resource, { schemaLocation: true })).toContain(
        'xsi:schemaLocation="http://sapwood.example/conformance/catalog/1.0.0 m&amp;&lt;x>.ecore"',
      );
    } finally {
      stored.contents.remove(catalog);
    }
  });
});
