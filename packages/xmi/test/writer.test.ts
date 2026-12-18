import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  createCDATAEntry,
  createCommentEntry,
  createTextEntry,
  globalRegistry,
  MemoryURIHandler,
  PackageRegistry,
  ResourceSet,
  SapwoodError,
  URI,
  type EClass,
  type FeatureMap,
  type FeatureMapEntry,
  type Resource,
} from "@emf-sapwood/core";
import { loadTree, type TreeNode } from "../../core/test/conformance/tree.js";
import { createXmiFormat, saveXmi, xmiFormat } from "../src/index.js";

// What the writer puts in a document is recorded on Java EMF, in the `xmi` scenarios. These tests
// cover what is Sapwood's own: the format in a resource set's registry. Reading is in reader.test.ts.

const path = fileURLToPath(new URL("../../../conformance/metamodels/catalog.json", import.meta.url));
const catalog = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const eClass = (name: string): EClass => catalog.getEClassifier(name) as EClass;

describe("xmiFormat", () => {
  it("writes and reads dates in the zone its options name", async () => {
    const store = new MemoryURIHandler();
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    set.uriConverter.handlers.push(store);
    const berlin = createXmiFormat({ timeZone: "Europe/Berlin" });
    set.resourceFormats.register("xmi", berlin);
    set.resourceFormats.registerContentType("application/xmi+xml", berlin);
    const resource = set.createResource("mem:/d.xmi");
    const sample = create(eClass("Sample"));
    const when = eClass("Sample").getEStructuralFeature("when")!;
    sample.eSet(when, new Date(Date.UTC(2026, 6, 15, 10)));
    resource.contents.add(sample);
    await resource.save();
    const text = new TextDecoder().decode((await store.read(URI.createURI("mem:/d.xmi"))).contents);
    expect(text).toContain('when="2026-07-15T12:00:00.000+0200"');

    await store.write(URI.createURI("mem:/e.xmi"), new TextEncoder().encode(text.replace("+0200", "")), "application/xmi+xml");
    const loaded = set.createResource("mem:/e.xmi");
    await loaded.load();
    expect((loaded.contents.get(0).eGet(when) as Date).getTime()).toBe(Date.UTC(2026, 6, 15, 10));
  });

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

describe("saveXmi with mixed content", () => {
  const mixedPath = fileURLToPath(new URL("../../../conformance/metamodels/mixed.json", import.meta.url));
  const mixed = loadTree(JSON.parse(readFileSync(mixedPath, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));

  function para(...entries: FeatureMapEntry[]): Resource {
    const set = new ResourceSet();
    set.packageRegistry.register(mixed);
    const resource = set.createResource("mem:/p.xmi");
    const object = create(mixed.getEClassifier("Para") as EClass);
    (object.eGet("mixed") as FeatureMap).addAll(entries);
    resource.contents.add(object);
    return resource;
  }

  it("refuses a comment or CDATA section the encoding cannot hold", () => {
    // Text is written with a character reference; a comment and a CDATA section cannot use one.
    // Java EMF writes a byte that reads back as another character.
    expect(saveXmi(para(createTextEntry("é")))).toContain("&#xe9;</mixed:Para>");
    for (const entry of [createCommentEntry("é"), createCDATAEntry("é")]) {
      const resource = para(createTextEntry("a"), entry);
      expect(() => saveXmi(resource)).toThrow(SapwoodError);
      expect(saveXmi(resource, { encoding: "UTF-8" })).toContain("é");
    }
  });

  it("writes a comment and a CDATA section as they are, as Java EMF does", () => {
    // Neither is escaped, so "--" and "]]>" give a document no XML reader takes back.
    expect(saveXmi(para(createCommentEntry("a -- b"), createCDATAEntry("c ]]> d")))).toContain("<!--a -- b--><![CDATA[c ]]> d]]></mixed:Para>");
  });
});
