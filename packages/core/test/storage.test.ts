import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  Decimal,
  create,
  EventType,
  generateUUID,
  globalRegistry,
  loadEmfJson,
  MemoryURIHandler,
  PackageRegistry,
  parseEmfJson,
  ResourceSet,
  SapwoodError,
  saveEmfJson,
  stringifyEmfJson,
  URI,
  type URIHandler,
  type EClass,
  type EList,
  type EObject,
  type Notification,
  type Resource,
} from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// Storage is Sapwood's own design (docs/decisions/0007): Java EMF's input and output is
// synchronous and is not what the conformance suite records. What a load or save puts in the
// document and which notifications it sends are recorded, in the emfjson scenarios.

const path = fileURLToPath(new URL("../../../conformance/metamodels/catalog.json", import.meta.url));
const catalog = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const NS = "http://sapwood.example/conformance/catalog/1.0.0#//";
const eClass = (name: string): EClass => catalog.getEClassifier(name) as EClass;

function newSet(handler: MemoryURIHandler): ResourceSet {
  const set = new ResourceSet();
  set.packageRegistry.register(catalog);
  set.uriConverter.handlers.push(handler);
  return set;
}

async function kindOf(action: () => Promise<unknown>): Promise<string> {
  try {
    await action();
  } catch (e) {
    return e instanceof SapwoodError ? e.kind : String(e);
  }
  return "no error";
}

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe("Resource.save and Resource.load", () => {
  it("loads again from storage after an unload, and resolves old objects to the new ones", async () => {
    const store = new MemoryURIHandler();
    const set = newSet(store);
    const a = set.createResource("mem:/a.json");
    const box = create(eClass("Box"));
    const note = create(eClass("Note"));
    note.eSet("name", "first");
    box.eSet("main", note);
    a.contents.add(box);
    await a.save();
    const b = set.createResource("mem:/b.json");
    const other = create(eClass("Box"));
    b.contents.add(other);
    other.eSet("pick", note);

    a.unload();
    expect(a.isLoaded).toBe(false);
    expect(a.contents.size).toBe(0);
    expect(note.eIsProxy()).toBe(true);
    expect(note.eResource()).toBeNull();

    // Resolving the stale reference loads the resource again and finds the new object.
    const resolved = (await set.resolveFeature(other, eClass("Box").getEStructuralFeature("pick")!)) as EObject;
    expect(a.isLoaded).toBe(true);
    expect(resolved).not.toBe(note);
    expect(resolved.eIsProxy()).toBe(false);
    expect(resolved.eGet("name")).toBe("first");
    expect(resolved.eResource()).toBe(a);
  });

  it("round-trips a resource through a URI handler, keeping a large long exact", async () => {
    const store = new MemoryURIHandler();
    const a = newSet(store).createResource("mem:/a.json");
    const sample = create(eClass("Sample"));
    sample.eSet("big", 9223372036854775807n);
    sample.eSet("letter", "é");
    a.contents.add(sample);
    await a.save();
    expect(text((await store.read("mem:/a.json")).contents)).toBe(`{"eClass":"${NS}Sample","big":9223372036854775807,"letter":"é"}`);

    const b = newSet(store).createResource("mem:/a.json");
    await b.load();
    expect(b.contents.get(0).eGet("big")).toBe(9223372036854775807n);
    expect(b.contents.get(0).eGet("letter")).toBe("é");
  });

  it("sends the recorded notifications and loads only once", async () => {
    const store = new MemoryURIHandler();
    await store.write("mem:/a.json", new TextEncoder().encode(`{"eClass":"${NS}Box","size":3}`));
    const r = newSet(store).createResource("mem:/a.json");
    const seen: Notification[] = [];
    r.eAdapters().add({ notifyChanged: (n) => seen.push(n) });
    await r.load();
    expect(seen.map((n) => [n.eventType, n.featureID])).toEqual([
      [EventType.ADD, 2],
      [EventType.SET, 4],
      [EventType.SET, 3],
    ]);
    await store.write("mem:/a.json", new TextEncoder().encode("[]"));
    await r.load();
    expect(r.contents.size).toBe(1);
    expect(seen.length).toBe(3);
  });

  it("rejects when nothing serves the URI, when nothing is stored, and when no format fits", async () => {
    const store = new MemoryURIHandler();
    const set = newSet(store);
    expect(await kindOf(() => set.createResource("file:/a.json").load())).toBe("Unsupported");
    expect(await kindOf(() => set.createResource("mem:/a.bin").save())).toBe("Unsupported");
    const missing = set.createResource("mem:/missing.json");
    expect(await kindOf(() => missing.load())).toBe("IllegalArgument");
    // As on Java EMF, the resource is then loaded and empty, and is not read again until unloaded.
    expect(missing.isLoaded).toBe(true);
    expect(missing.errors).toEqual([]);
    await store.write("mem:/missing.json", new TextEncoder().encode(`{"eClass":"${NS}Note"}`));
    await missing.load();
    expect(missing.contents.size).toBe(0);
    missing.unload();
    await missing.load();
    expect(missing.contents.size).toBe(1);
  });

  it("counts a resource as loaded when the stored text is refused", async () => {
    const store = new MemoryURIHandler();
    await store.write("mem:/bad.json", new TextEncoder().encode("{not json"));
    const r = newSet(store).createResource("mem:/bad.json");
    expect(await kindOf(() => r.load())).toBe("IllegalArgument");
    expect(r.isLoaded).toBe(true);
    expect(r.contents.size).toBe(0);
  });

  it("uses a format registered on the resource set", async () => {
    const store = new MemoryURIHandler();
    const set = newSet(store);
    set.resourceFormats.register("*", {
      read: (resource) => void resource.contents.add(create(eClass("Note"))),
      write: () => Uint8Array.from([1, 2]),
    });
    const r = set.createResource("mem:/a.note");
    await r.save();
    expect((await store.read("mem:/a.note")).contents).toEqual(Uint8Array.from([1, 2]));
    const again = newSet(store);
    again.resourceFormats.register("note", { read: (resource) => void resource.contents.add(create(eClass("Note"))), write: () => new Uint8Array() });
    const loaded = again.createResource("mem:/a.note");
    await loaded.load();
    expect(loaded.contents.get(0).eClass().name).toBe("Note");
  });
});

describe("formats by content type", () => {
  const note = {
    contentType: "application/x-note",
    read: (resource: Resource) => void resource.contents.add(create(eClass("Note"))),
    write: () => Uint8Array.from([7]),
  };

  it("picks the format by the stored content type before the extension", async () => {
    const store = new MemoryURIHandler();
    await store.write("mem:/a.json", Uint8Array.from([7]), "Application/X-Note; charset=utf-8");
    const set = newSet(store);
    set.resourceFormats.registerContentType("application/x-note", note);
    const r = set.createResource("mem:/a.json");
    await r.load();
    expect(r.contents.get(0).eClass().name).toBe("Note");
    expect(r.contentType).toBe("Application/X-Note; charset=utf-8");
  });

  it("loads emfjson from a URI without an extension", async () => {
    const store = new MemoryURIHandler();
    await store.write("mem:/models/42", new TextEncoder().encode(`{"eClass":"${NS}Box","size":3}`), "application/json");
    const r = newSet(store).createResource("mem:/models/42");
    await r.load();
    expect(r.contents.get(0).eGet(eClass("Box").getEStructuralFeature("size")!)).toBe(3);
    await r.save();
    expect((await store.read("mem:/models/42")).contentType).toBe("application/json");
  });

  it("falls back to the extension when the content type is unknown or absent", async () => {
    const store = new MemoryURIHandler();
    await store.write("mem:/a.json", new TextEncoder().encode("[]"), "application/octet-stream");
    await store.write("mem:/b.json", new TextEncoder().encode("[]"));
    const set = newSet(store);
    for (const uri of ["mem:/a.json", "mem:/b.json"]) {
      const r = set.createResource(uri);
      await r.load();
      expect(r.isLoaded).toBe(true);
    }
  });

  it("saves with the format's content type, chosen by the resource's content type", async () => {
    const store = new MemoryURIHandler();
    const set = newSet(store);
    set.resourceFormats.registerContentType("application/x-note", note);
    const r = set.createResource("mem:/plain");
    await expect(r.save()).rejects.toThrow(SapwoodError);
    r.contentType = "application/x-note";
    await r.save();
    expect(await store.read("mem:/plain")).toEqual({ contents: Uint8Array.from([7]), contentType: "application/x-note" });
    const json = set.createResource("mem:/b.json");
    await json.save();
    expect((await store.read("mem:/b.json")).contentType).toBe("application/json");
  });
});

describe("resolution through URI handlers", () => {
  it("loads the target's resource from storage and replaces the proxy", async () => {
    const store = new MemoryURIHandler();
    const writer = newSet(store);
    const b = writer.createResource("mem:/dir/b.json");
    const note = create(eClass("Note"));
    note.eSet("text", "hello");
    b.contents.add(note);
    const a = writer.createResource("mem:/a.json");
    const box = create(eClass("Box"));
    box.eSet("pick", note);
    a.contents.add(box);
    await a.save();
    await b.save();
    expect(text((await store.read("mem:/a.json")).contents)).toBe(`{"eClass":"${NS}Box","pick":{"eClass":"${NS}Note","$ref":"dir/b.json#/"}}`);

    const reader = newSet(store);
    const loaded = reader.createResource("mem:/a.json");
    await loaded.load();
    const holder = loaded.contents.get(0);
    expect((holder.eGet("pick") as EObject).eIsProxy()).toBe(true);
    const pick = (await reader.resolveFeature(holder, "pick")) as EObject;
    expect(pick.eIsProxy()).toBe(false);
    expect(pick.eGet("text")).toBe("hello");
    expect(reader.getResource("mem:/dir/b.json")?.contents.get(0)).toBe(pick);
  });

  it("leaves a proxy in place when its resource is not stored, and reports that on the resource", async () => {
    const store = new MemoryURIHandler();
    await store.write("mem:/a.json", new TextEncoder().encode(`{"eClass":"${NS}Box","notes":[{"eClass":"${NS}Note","$ref":"gone.json#/"}]}`));
    const set = newSet(store);
    const r = set.createResource("mem:/a.json");
    await r.load();
    await set.resolveAll();
    expect((r.contents.get(0).eGet("notes") as EList<EObject>).get(0).eIsProxy()).toBe(true);
    expect(r.errors).toEqual([]);
    const gone = set.getResource("mem:/gone.json");
    expect(gone?.isLoaded).toBe(true);
    expect(gone?.errors.map((e) => e.kind)).toEqual(["IO"]);
  });
});

describe("parseEmfJson", () => {
  it("reads what JSON.parse reads", () => {
    const source = ` {"a":[1,-2.5,1000,true,false,null,"x\\n\\u00e9\\"",{}],"b":{"c":[]},"__proto__":1} `;
    expect(parseEmfJson(source)).toEqual(JSON.parse(source));
    expect(Object.keys(parseEmfJson(source) as object)).toEqual(["a", "b", "__proto__"]);
  });

  it("keeps integers beyond the safe range exact and leaves the rest as numbers", () => {
    expect(parseEmfJson("[9007199254740991,9007199254740993,-9223372036854775808,1e+30,0.1]")).toEqual([
      9007199254740991,
      9007199254740993n,
      -9223372036854775808n,
      1e30,
      0.1,
    ]);
    expect(stringifyEmfJson(parseEmfJson("[9007199254740993]"))).toBe("[9007199254740993]");
  });

  it("keeps a number a JavaScript number would change as a Decimal with its digits", () => {
    const read = parseEmfJson("[1.10,1e3,1E+400,0.1000000000000000055511151231257827,1.0E10,-0.0]") as Decimal[];
    expect(read.every((each) => each instanceof Decimal)).toBe(true);
    expect(read.map(String)).toEqual(["1.10", "1E+3", "1E+400", "0.1000000000000000055511151231257827", "1.0E+10", "0.0"]);
    expect(stringifyEmfJson(read)).toBe("[1.10,1E+3,1E+400,0.1000000000000000055511151231257827,1.0E+10,0.0]");
  });

  it("finds a number that needs exactness wherever JSON puts one, and is not misled by strings", () => {
    expect(parseEmfJson("1.10")).toBeInstanceOf(Decimal);
    expect(parseEmfJson('{"a" :\n\t 1.10}')).toEqual({ a: Decimal.parse("1.10") });
    expect(parseEmfJson("[1,\r\n 2, 9007199254740993]")).toEqual([1, 2, 9007199254740993n]);
    // Digits in strings, even after a colon or a comma, change nothing.
    expect(parseEmfJson('{"t":"a:1.10, 9007199254740993","n":[1, 0.5]}')).toEqual({ t: "a:1.10, 9007199254740993", n: [1, 0.5] });
    expect(parseEmfJson('{"t":"x:1.10","n":1.10}')).toEqual({ t: "x:1.10", n: Decimal.parse("1.10") });
  });

  for (const bad of ["", "{", "[1,]", "{'a':1}", "01", "1 2", '"a\nb"', "nul", '{"a" 1}', "NaN"]) {
    it(`refuses ${JSON.stringify(bad)}`, () => {
      expect(() => parseEmfJson(bad)).toThrow(SapwoodError);
    });
  }
});

describe("resource IDs", () => {
  it("generates IDs in Java EMF's form", () => {
    const ids = new Set(Array.from({ length: 50 }, () => generateUUID()));
    expect(ids.size).toBe(50);
    for (const id of ids) {
      expect(id).toMatch(/^_[A-Za-z0-9_-]{22}$/);
    }
  });

  it("round-trips generated IDs through storage", async () => {
    const store = new MemoryURIHandler();
    const r = newSet(store).createResource("mem:/a.json", { useUUIDs: true });
    const box = create(eClass("Box"));
    const note = create(eClass("Note"));
    (box.eGet(eClass("Box").getEStructuralFeature("items")!) as EList<EObject>).add(note);
    r.contents.add(box);
    const id = r.getID(note) as string;
    await store.write("mem:/a.json", new TextEncoder().encode(stringifyEmfJson(saveEmfJson(r, { useIds: true }))));
    const again = newSet(store).createResource("mem:/a.json");
    loadEmfJson(again, parseEmfJson(new TextDecoder().decode((await store.read("mem:/a.json")).contents)), { useIds: true });
    expect(again.getEObject(id)?.eClass().name).toBe("Note");
    expect(again.getID(again.contents.get(0))).toBe(r.getID(box));
  });

  it("treats '@id' as an unknown property unless asked, and refuses one that is not text", () => {
    const set = newSet(new MemoryURIHandler());
    const plain = set.createResource("mem:/p.json");
    loadEmfJson(plain, { eClass: `${NS}Box`, "@id": "B" });
    expect(plain.getEObject("B")).toBeNull();
    expect(plain.errors).toHaveLength(1);
    const bad = set.createResource("mem:/q.json");
    expect(() => loadEmfJson(bad, { eClass: `${NS}Box`, "@id": 5 }, { useIds: true })).toThrow(SapwoodError);
  });
});

describe("resource URIs", () => {
  it("refuses a null URI (deviation D6)", () => {
    const resource = newSet(new MemoryURIHandler()).createResource("mem:/dir/a.json");
    expect(() => {
      resource.uri = null as unknown as string;
    }).toThrow(SapwoodError);
    expect(resource.uri.toString()).toBe("mem:/dir/a.json");
  });

  it("holds its URI as a URI, given one or its text", () => {
    const set = newSet(new MemoryURIHandler());
    const byText = set.createResource("mem:/dir/a.json");
    const byURI = set.createResource(URI.createURI("mem:/dir/b.json"));
    expect(byText.uri).toBeInstanceOf(URI);
    expect(byText.uri.lastSegment).toBe("a.json");
    expect(byURI.uri.toString()).toBe("mem:/dir/b.json");
    expect(set.getResource(URI.createURI("mem:/dir/a.json"))).toBe(byText);
    expect(set.getResource("mem:/dir/b.json")).toBe(byURI);
    expect(() => set.createResource(URI.createURI("mem:/dir/a.json"))).toThrow(SapwoodError);
  });

  it("hands URIs without a fragment to the handlers", async () => {
    const seen: URI[] = [];
    const inner = new MemoryURIHandler();
    const handler: URIHandler = {
      canHandle: (uri) => uri.scheme === "mem",
      read: (uri) => (seen.push(uri), inner.read(uri)),
      write: (uri, contents, contentType) => (seen.push(uri), inner.write(uri, contents, contentType)),
      exists: (uri) => inner.exists(uri),
      delete: (uri) => inner.delete(uri),
    };
    const set = new ResourceSet();
    set.packageRegistry.register(catalog);
    set.uriConverter.handlers.push(handler);
    const r = set.createResource("mem:/a.json");
    r.contents.add(create(eClass("Box")));
    await r.save();
    expect(seen.map((uri) => uri.toString())).toEqual(["mem:/a.json"]);
    expect(seen[0]).toBeInstanceOf(URI);
    expect(set.uriConverter.getURIHandler("mem:/a.json#/")).toBe(handler);
    expect(set.uriConverter.getURIHandler(URI.createURI("file:/a.json"))).toBeNull();
  });

  it("saves under the URI it has now, and leaves what was stored under the old one", async () => {
    const store = new MemoryURIHandler();
    const set = newSet(store);
    const r = set.createResource("mem:/old.json");
    r.contents.add(create(eClass("Box")));
    await r.save();
    r.uri = "mem:/new.json";
    await r.save();
    expect(await store.exists("mem:/old.json")).toBe(true);
    expect(await store.exists(URI.createURI("mem:/new.json"))).toBe(true);
    expect(r.isModified).toBe(false);
  });
});

describe("MemoryURIHandler.list", () => {
  it("lists the URIs stored directly under a folder's URI, sorted, with or without its closing slash", async () => {
    const store = new MemoryURIHandler();
    for (const path of ["shelf/b.xmi", "shelf/a.xmi", "shelf/notes/c.xmi", "shelves/d.xmi", "shelf.xmi"]) {
      await store.write(`mem:/${path}`, new TextEncoder().encode(path));
    }
    const names = async (folder: string) => (await store.list(folder)).map(String);
    expect(await names("mem:/shelf")).toEqual(["mem:/shelf/a.xmi", "mem:/shelf/b.xmi"]);
    expect(await names("mem:/shelf/")).toEqual(["mem:/shelf/a.xmi", "mem:/shelf/b.xmi"]);
    expect(await names("mem:/shelf/notes/")).toEqual(["mem:/shelf/notes/c.xmi"]);
    expect(await names("mem:/missing/")).toEqual([]);
    await store.delete("mem:/shelf/a.xmi");
    expect(await names("mem:/shelf/")).toEqual(["mem:/shelf/b.xmi"]);
  });
});
