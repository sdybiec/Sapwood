import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  formatSupport,
  globalRegistry,
  MemoryURIHandler,
  PackageRegistry,
  ResourceSet,
  SapwoodError,
  URI,
  VersionMismatch,
  type EClass,
  type EList,
  type Resource,
} from "@emf-sapwood/core";
import { loadTree, type TreeNode } from "../../core/test/conformance/tree.js";
import { createXmiFormat, ecoreFormat, loadXmi, rootNsURI, saveXmi, xmiFormat } from "../src/index.js";

// What the reader makes of a document is recorded on Java EMF, in the `xmi/load-*` scenarios. These
// tests cover what is Sapwood's own or what Java EMF does badly (docs/decisions/0016).

const path = fileURLToPath(new URL("../../../conformance/metamodels/catalog.json", import.meta.url));
const catalog = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const eClass = (name: string): EClass => catalog.getEClassifier(name) as EClass;

const NS = 'xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:catalog="http://sapwood.example/conformance/catalog/1.0.0"';
const HEADER = '<?xml version="1.0" encoding="UTF-8"?>\n';

function resource(uri = "mem:/r.xmi"): Resource {
  const set = new ResourceSet();
  set.packageRegistry.register(catalog);
  return set.createResource(uri);
}

/** Loads a document and answers the kinds of the errors it left, after checking that it threw if any. */
function kinds(into: Resource, document: string | Uint8Array): string[] {
  let threw = false;
  try {
    loadXmi(into, document);
  } catch (e) {
    expect(e).toBeInstanceOf(SapwoodError);
    expect((e as SapwoodError).kind).toBe("IllegalArgument");
    threw = true;
  }
  const found = into.errors.map((each) => each.kind ?? "none");
  expect(threw).toBe(found.length > 0);
  return found;
}

describe("loadXmi", () => {
  it("refuses a document type declaration and reads nothing of the document", () => {
    const plain = resource();
    expect(kinds(plain, `${HEADER}<!DOCTYPE note>\n<catalog:Note ${NS} name="n"/>\n`)).toEqual(["XMI"]);
    expect(plain.contents.size).toBe(0);
    expect(plain.isLoaded).toBe(true);

    const entity = resource();
    expect(kinds(entity, `${HEADER}<!DOCTYPE note [<!ENTITY who "x">]>\n<catalog:Note ${NS} name="&who;"/>\n`)).toEqual(["XMI"]);
    expect(entity.contents.size).toBe(0);
  });

  it("reports a root that names an enum or a data type as a class that is not found", () => {
    const made = resource();
    expect(kinds(made, `${HEADER}<catalog:Color ${NS}/>\n`)).toEqual(["ClassNotFound"]);
    expect(made.contents.size).toBe(0);
  });

  it("refuses bytes the declared encoding cannot hold", () => {
    const ascii = new Uint8Array([...new TextEncoder().encode(`<?xml version="1.0" encoding="US-ASCII"?>\n<catalog:Note ${NS} name="caf`), 0xe9, ...new TextEncoder().encode('"/>\n')]);
    expect(kinds(resource(), ascii)).toEqual(["XMI"]);

    const utf8 = new Uint8Array([...new TextEncoder().encode(`${HEADER}<catalog:Note ${NS} name="caf`), 0xe9, ...new TextEncoder().encode('"/>\n')]);
    expect(kinds(resource(), utf8)).toEqual(["XMI"]);
  });

  it("refuses an encoding it does not know", () => {
    const made = resource();
    expect(kinds(made, new TextEncoder().encode(`<?xml version="1.0" encoding="Cp1252"?>\n<catalog:Note ${NS}/>\n`))).toEqual(["XMI"]);
  });

  it("takes text as it is, whatever encoding its declaration names", () => {
    const made = resource();
    expect(kinds(made, `<?xml version="1.0" encoding="ISO-8859-1"?>\n<catalog:Note ${NS} text="café \u{1f600}"/>\n`)).toEqual([]);
    expect(made.contents.get(0).eGet(eClass("Note").getEStructuralFeature("text")!)).toBe("café \u{1f600}");
  });
});

describe("xmiFormat", () => {
  it("reads through a resource set's format registry, and writes back what it read", async () => {
    const document = `${HEADER}<catalog:Box ${NS}>\n  <first name="in" text="café"/>\n</catalog:Box>\n`;
    const store = new MemoryURIHandler();
    await store.write(URI.createURI("mem:/a.xmi"), new TextEncoder().encode(document));
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    set.uriConverter.handlers.push(store);
    set.resourceFormats.register("xmi", xmiFormat);
    const made = set.createResource("mem:/a.xmi");

    await made.load();

    expect(made.errors).toEqual([]);
    expect(made.contents.size).toBe(1);
    expect(made.contents.get(0).eClass()).toBe(eClass("Box"));

    // The encoding of the document that was read is kept, so the bytes come back the same.
    await made.save();
    const bytes = (await store.read(URI.createURI("mem:/a.xmi"))).contents;
    expect(new TextDecoder("utf-8", { fatal: true }).decode(bytes)).toBe(document);
  });

  it("leaves the errors in the resource when the stored document is wrong", async () => {
    const store = new MemoryURIHandler();
    await store.write(URI.createURI("mem:/b.xmi"), new TextEncoder().encode(`${HEADER}<catalog:Note ${NS} nothing="x"/>\n`));
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    set.uriConverter.handlers.push(store);
    set.resourceFormats.register("xmi", createXmiFormat());
    const made = set.createResource("mem:/b.xmi");

    await expect(made.load()).rejects.toBeInstanceOf(SapwoodError);
    expect(made.errors.map((each) => each.kind)).toEqual(["FeatureNotFound"]);
    expect(made.isLoaded).toBe(true);
    expect(made.contents.size).toBe(1);
  });

  it("cannot store a document whose kept encoding is UTF-16", () => {
    const text = `<?xml version="1.0" encoding="UTF-16"?>\n<catalog:Note ${NS} name="n"/>\n`;
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes.set([0xfe, 0xff]);
    for (let i = 0; i < text.length; i++) {
      bytes[2 + i * 2] = text.charCodeAt(i) >> 8;
      bytes[3 + i * 2] = text.charCodeAt(i) & 0xff;
    }
    const made = resource();
    expect(kinds(made, bytes)).toEqual([]);
    expect(saveXmi(made).startsWith('<?xml version="1.0" encoding="UTF-16"?>')).toBe(true);
    expect(() => xmiFormat.write(made)).toThrow(SapwoodError);
    expect(new TextDecoder().decode(createXmiFormat({ encoding: "UTF-8" }).write(made))).toContain('encoding="UTF-8"');
  });
});

describe("ecoreFormat", () => {
  it("stores a metamodel as Java EMF does, through a resource set", async () => {
    const file = fileURLToPath(new URL("../../../conformance/fixtures/xmi/library.ecore", import.meta.url));
    const written = readFileSync(file);
    const store = new MemoryURIHandler();
    await store.write(URI.createURI("mem:/m/library.ecore"), written);
    const set = new ResourceSet();
    set.uriConverter.handlers.push(store);
    set.resourceFormats.register("ecore", ecoreFormat);
    const made = set.createResource("mem:/m/library.ecore");

    await made.load();
    expect(made.errors).toEqual([]);
    const pkg = made.contents.get(0);
    expect(pkg.eGet(pkg.eClass().getEStructuralFeature("name")!)).toBe("library");

    await store.delete(URI.createURI("mem:/m/library.ecore"));
    await made.save();
    expect(Buffer.from((await store.read(URI.createURI("mem:/m/library.ecore"))).contents).equals(written)).toBe(true);
  });
});

describe("formatSupport.insertUnchecked", () => {
  it("adds a value a unique list already holds, and still refuses a value of the wrong type", () => {
    const box = create(eClass("Box"));
    const note = create(eClass("Note"));
    const notes = box.eGet(eClass("Box").getEStructuralFeature("notes")!) as EList<unknown>;
    notes.add(note);
    expect(notes.add(note)).toBe(false);
    formatSupport.insertUnchecked(notes, 0, note);
    expect(notes.size).toBe(2);
    expect(() => formatSupport.insertUnchecked(notes, 0, box)).toThrow(SapwoodError);
    expect(() => formatSupport.insertUnchecked(notes, 5, note)).toThrow(SapwoodError);
  });
});

describe("rootNsURI", () => {
  const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
  const V1 = "http://sapwood.example/conformance/catalog/1.0.0";

  it("reads the namespace of the document element", () => {
    expect(rootNsURI(bytes(`<?xml version="1.0"?>\n<!-- c --><catalog:Box xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:catalog="${V1}" size="3"/>`))).toBe(V1);
    expect(rootNsURI(bytes(`<Box xmlns="${V1}"/>`))).toBe(V1);
  });

  it("reads the first root under an xmi:XMI element", () => {
    const text = `<?xml version="1.0" encoding="ASCII"?>\n<xmi:XMI xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:catalog="${V1}">\n  <catalog:Box/>\n  <other:Thing xmlns:other="http://elsewhere/2.0.0"/>\n</xmi:XMI>`;
    expect(rootNsURI(bytes(text))).toBe(V1);
  });

  it("gives null when it cannot tell", () => {
    expect(rootNsURI(bytes(`<xmi:XMI xmlns:xmi="http://www.omg.org/XMI"></xmi:XMI>`))).toBeNull();
    expect(rootNsURI(bytes(`<Box/>`))).toBeNull();
    expect(rootNsURI(bytes(`not xml`))).toBeNull();
    expect(rootNsURI(bytes(`<!DOCTYPE x><Box xmlns="${V1}"/>`))).toBeNull();
  });

  it("lets Resource.load refuse an older XMI document before reading it", async () => {
    const store = new MemoryURIHandler();
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    set.packageRegistry.require("http://sapwood.example/conformance/catalog/2.0.0");
    set.uriConverter.handlers.push(store);
    set.resourceFormats.register("xmi", xmiFormat);
    await store.write("mem:/old.xmi", bytes(`<?xml version="1.0" encoding="UTF-8"?>\n<catalog:Box xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:catalog="${V1}"/>`));
    const resource = set.createResource("mem:/old.xmi");
    const kind = await resource.load().then(
      () => "loaded",
      (e: unknown) => (e instanceof SapwoodError ? e.kind : String(e)),
    );
    expect(kind).toBe("VersionMismatch");
    expect(resource.isLoaded).toBe(false);
    await resource.load({ readOnlyOlderVersions: true });
    expect(resource.isReadOnly).toBe(true);
    expect(resource.contents.get(0).eClass()).toBe(eClass("Box"));
  });

  it("lets Resource.load refuse an XMI document newer than every registered version", async () => {
    const store = new MemoryURIHandler();
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    set.uriConverter.handlers.push(store);
    set.resourceFormats.register("xmi", xmiFormat);
    const newer = "http://sapwood.example/conformance/catalog/2.0.0";
    await store.write("mem:/new.xmi", bytes(`<?xml version="1.0" encoding="UTF-8"?>\n<catalog:Box xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:catalog="${newer}"/>`));
    const resource = set.createResource("mem:/new.xmi");
    const error = await resource.load({ readOnlyNewerVersions: true }).then(
      () => null,
      (e: unknown) => e as VersionMismatch,
    );
    expect(error).toBeInstanceOf(VersionMismatch);
    expect(error?.direction).toBe("newer");
    expect(error?.found).toBe(newer);
    expect(error?.required).toBe(V1);
    expect(resource.isLoaded).toBe(false);
  });
});
