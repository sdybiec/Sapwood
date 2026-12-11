import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  URI,
  createProxy,
  EventType,
  globalRegistry,
  PackageRegistry,
  ResourceSet,
  type EClass,
  type EList,
  type EObject,
  type Notification,
  type Resource,
} from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

const path = fileURLToPath(new URL("../../../conformance/metamodels/library.json", import.meta.url));
const registry = new PackageRegistry(globalRegistry);
const library = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, registry);
registry.register(library);
const eClass = (name: string): EClass => library.getEClassifier(name) as EClass;

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1));

/** A resource set whose loader builds `mem:/writers` (one library with one writer) after a tick. */
function setUp(): { set: ResourceSet; book: EObject; holder: Resource; loads: string[]; writer: () => EObject } {
  const set = new ResourceSet();
  const loads: string[] = [];
  let writer: EObject | null = null;
  set.loader = async (resource) => {
    loads.push(resource.uri.toString());
    await tick();
    if (resource.uri.toString() !== "mem:/writers") {
      throw new Error(`cannot open ${resource.uri}`);
    }
    const root = create(eClass("Library"));
    writer = create(eClass("Writer"));
    (root.eGet("writers") as EList<EObject>).add(writer);
    resource.contents.add(root);
  };
  const holder = set.createResource("mem:/books");
  const book = create(eClass("Book"));
  holder.contents.add(book);
  return { set, book, holder, loads, writer: () => writer as EObject };
}

describe("asynchronous proxy resolution", () => {
  it("reads return the proxy and never load", () => {
    const { set, book, loads } = setUp();
    const proxy = createProxy(eClass("Writer"), "mem:/writers#//@writers.0");
    book.eSet("author", proxy);
    expect(book.eGet("author")).toBe(proxy);
    expect(proxy.eIsProxy()).toBe(true);
    expect(loads).toEqual([]);
    expect(set.getResource("mem:/writers")).toBeNull();
  });

  it("resolveFeature loads the target resource, replaces the proxy and notifies RESOLVE", async () => {
    const { set, book, loads, writer } = setUp();
    const proxy = createProxy(eClass("Writer"), "mem:/writers#//@writers.0");
    book.eSet("author", proxy);
    const seen: Notification[] = [];
    book.eAdapters().add({ notifyChanged: (n) => seen.push(n) });

    const pending = set.resolveFeature(book, "author");
    expect(book.eGet("author")).toBe(proxy); // still the proxy while the load is in flight
    expect(await pending).toBe(writer());

    expect(book.eGet("author")).toBe(writer());
    expect(loads).toEqual(["mem:/writers"]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ eventType: EventType.RESOLVE, oldValue: proxy, newValue: writer(), isTouch: true });
    expect(set.getResource("mem:/writers")?.isLoaded).toBe(true);
  });

  it("loads a resource once for concurrent resolutions", async () => {
    const { set, book, loads, writer } = setUp();
    const other = create(eClass("Book"));
    book.eSet("author", createProxy(eClass("Writer"), "mem:/writers#//@writers.0"));
    other.eSet("author", createProxy(eClass("Writer"), "mem:/writers#//@writers.0"));
    await Promise.all([set.resolveFeature(book, "author"), set.resolveFeature(other, "author")]);
    expect(loads).toEqual(["mem:/writers"]);
    expect(other.eGet("author")).toBe(writer());
  });

  it("resolve returns the target without replacing anything", async () => {
    const { set, book, writer } = setUp();
    const proxy = createProxy(eClass("Writer"), "mem:/writers#//@writers.0");
    book.eSet("author", proxy);
    expect(await set.resolve(proxy)).toBe(writer());
    expect(book.eGet("author")).toBe(proxy);
  });

  it("keeps an unresolvable proxy and reports the failed load on the resource that failed", async () => {
    const { set, book, holder } = setUp();
    const missing = createProxy(eClass("Writer"), "mem:/nowhere#/");
    const badFragment = createProxy(eClass("Book"), "mem:/writers#//@shelves.3");
    book.eSet("author", missing);
    (book.eGet("related") as EList<EObject>).add(badFragment);

    await set.resolveAll(holder);
    await set.resolveAll(holder); // the failed resource counts as loaded and is not tried again

    expect(book.eGet("author")).toBe(missing);
    expect((book.eGet("related") as EList<EObject>).toArray()).toEqual([badFragment]);
    // As on Java EMF, the holder's resource reports nothing; the proxy that stays is the sign.
    expect(holder.errors).toEqual([]);
    const failed = set.getResource("mem:/nowhere");
    expect(failed?.isLoaded).toBe(true);
    expect(failed?.errors.map((e) => e.message)).toEqual(["cannot open mem:/nowhere"]);
  });

  it("does not overwrite a reference that changed while the resource loaded", async () => {
    const { set, book } = setUp();
    const local = create(eClass("Writer"));
    book.eSet("author", createProxy(eClass("Writer"), "mem:/writers#//@writers.0"));
    const pending = set.resolveFeature(book, "author");
    book.eSet("author", local);
    expect(await pending).toBe(local);
  });

  it("resolveAll without a scope follows references into the resources it loads", async () => {
    const set = new ResourceSet();
    const made = new Map<string, EObject>();
    set.loader = async (resource) => {
      await tick();
      const book = create(eClass("Book"));
      made.set(resource.uri.toString(), book);
      if (resource.uri.toString() === "mem:/b") {
        (book.eGet("related") as EList<EObject>).add(createProxy(eClass("Book"), "mem:/c#/"));
      }
      resource.contents.add(book);
    };
    const first = create(eClass("Book"));
    (first.eGet("related") as EList<EObject>).add(createProxy(eClass("Book"), "mem:/b#/"));
    set.createResource("mem:/a").contents.add(first);

    await set.resolveAll();

    expect(set.resources.map((r) => r.uri.toString())).toEqual(["mem:/a", "mem:/b", "mem:/c"]);
    expect((first.eGet("related") as EList<EObject>).get(0)).toBe(made.get("mem:/b"));
    expect((made.get("mem:/b")!.eGet("related") as EList<EObject>).get(0)).toBe(made.get("mem:/c"));
  });

  it("resolves containment proxies across resources, keeping each target in its own resource", async () => {
    const set = new ResourceSet();
    const built = new Map<string, EObject>();
    set.loader = async (resource) => {
      await tick();
      const shelf = create(eClass("Shelf"));
      if (resource.uri.toString() === "mem:/outer") {
        (shelf.eGet("subShelves") as EList<EObject>).add(createProxy(eClass("Shelf"), "mem:/inner#/"));
      }
      built.set(resource.uri.toString(), shelf);
      resource.contents.add(shelf);
    };
    const root = create(eClass("Library"));
    set.createResource("mem:/root").contents.add(root);
    (root.eGet("shelves") as EList<EObject>).add(createProxy(eClass("Shelf"), "mem:/outer#/"));

    await set.resolveAll();

    const outer = built.get("mem:/outer") as EObject;
    const inner = built.get("mem:/inner") as EObject;
    expect((root.eGet("shelves") as EList<EObject>).toArray()).toEqual([outer]);
    expect((outer.eGet("subShelves") as EList<EObject>).toArray()).toEqual([inner]);
    expect(inner.eContainer()).toBe(outer);
    expect(outer.eContainer()).toBe(root);
    expect(outer.eResource()?.uri.toString()).toBe("mem:/outer");
    expect(inner.eResource()?.uri.toString()).toBe("mem:/inner");
  });

  it("holds a proxy's URI as a URI, given one or its text", () => {
    const byText = createProxy(eClass("Writer"), "mem:/writers#//@writers.0");
    const uri = byText.eProxyURI();
    expect(uri).toBeInstanceOf(URI);
    expect(uri?.fragment).toBe("//@writers.0");
    expect(uri?.trimFragment().toString()).toBe("mem:/writers");
    const byURI = createProxy(eClass("Writer"), URI.createURI("mem:/writers#//@writers.0"));
    expect(byURI.eProxyURI()?.equals(uri)).toBe(true);
    expect(create(eClass("Writer")).eProxyURI()).toBeNull();
  });

  it("resolves a classifier proxy in eClassifier, the raw type and the holder at once (deviation D4)", async () => {
    const ecore = (name: string): EClass => globalRegistry.getEPackage("http://www.eclipse.org/emf/2002/Ecore")?.getEClassifier(name) as EClass;
    const list = (object: EObject, feature: string): EList<EObject> => object.eGet(feature) as EList<EObject>;
    const set = new ResourceSet();
    const target = create(ecore("EClass"));
    target.eSet("name", "T");
    const other = create(ecore("EPackage"));
    list(other, "eClassifiers").add(target);
    set.createResource("mem:/b.ecore").contents.add(other);

    const holder = create(ecore("EClass"));
    const reference = create(ecore("EReference"));
    list(holder, "eStructuralFeatures").add(reference);
    set.createResource("mem:/a.ecore").contents.add(holder);
    list(holder, "eSuperTypes").add(createProxy(ecore("EClass"), "mem:/b.ecore#//T"));
    reference.eSet("eType", createProxy(ecore("EClass"), "mem:/b.ecore#//T"));
    const superType = list(holder, "eGenericSuperTypes").get(0);
    const type = reference.eGet("eGenericType") as EObject;

    // Resolved through the generic type: the holder follows. (The scenario covers the other way.)
    const events: string[] = [];
    for (const object of [superType, type, holder, reference]) {
      object.eAdapters().add({ notifyChanged: (n: Notification) => events.push(`${n.feature?.name} ${n.eventType === EventType.RESOLVE ? "RESOLVE" : n.eventType}`) });
    }
    expect(await set.resolveFeature(superType, "eClassifier")).toBe(target);
    expect(superType.eGet("eRawType")).toBe(target);
    expect([...list(holder, "eSuperTypes")]).toEqual([target]);
    expect(await set.resolveFeature(type, "eClassifier")).toBe(target);
    expect(type.eGet("eRawType")).toBe(target);
    expect(reference.eGet("eType")).toBe(target);
    expect(events).toEqual([
      "eClassifier RESOLVE",
      "eRawType RESOLVE",
      "eSuperTypes RESOLVE",
      "eClassifier RESOLVE",
      "eRawType RESOLVE",
      "eType RESOLVE",
    ]);
  });
});
