import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  compareVersions,
  create,
  globalRegistry,
  MemoryURIHandler,
  PackageRegistry,
  parseVersion,
  ResourceSet,
  SapwoodError,
  saveEmfJson,
  stringifyEmfJson,
  versionOf,
  VersionMismatch,
  type EClass,
  type EList,
  type EObject,
  type EPackage,
} from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// Version detection is Sapwood's own design (docs/decisions/0024), after Cambium's identity
// rule; Java EMF has nothing to record.

const path = fileURLToPath(new URL("../../../conformance/metamodels/catalog.json", import.meta.url));
const source = readFileSync(path, "utf8");
const V1 = "http://sapwood.example/conformance/catalog/1.0.0";
const V2 = "http://sapwood.example/conformance/catalog/2.0.0";

/** The catalog metamodel at a given version: the same classes under another namespace URI. */
function catalogAt(nsURI: string): EPackage {
  return loadTree(JSON.parse(source.replaceAll(V1, nsURI)) as TreeNode, new PackageRegistry(globalRegistry));
}

const v1 = catalogAt(V1);
const v2 = catalogAt(V2);

/** A resource set that knows both versions and requires the given one, with a stored document at `nsURI`'s version. */
async function setUp(required: string, documentAt: EPackage) {
  const store = new MemoryURIHandler();
  const writer = new ResourceSet();
  writer.packageRegistry.register(documentAt);
  writer.uriConverter.handlers.push(store);
  const out = writer.createResource("mem:/doc.json");
  const box = create(documentAt.getEClassifier("Box") as EClass);
  box.eSet("size", 3);
  (box.eGet("items") as EList<EObject>).add(create(documentAt.getEClassifier("Note") as EClass));
  out.contents.add(box);
  await out.save();

  const set = new ResourceSet();
  set.packageRegistry.register(v1);
  set.packageRegistry.register(v2);
  set.packageRegistry.require(required);
  set.uriConverter.handlers.push(store);
  return { set, resource: set.createResource("mem:/doc.json") };
}

describe("versions", () => {
  it("parses and compares major.minor.patch segment by segment", () => {
    expect(parseVersion("1.10.0")).toEqual({ major: 1, minor: 10, patch: 0 });
    expect(parseVersion("1.0")).toBeNull();
    expect(parseVersion("01.0.0")).toBeNull();
    const order = ["1.10.0", "1.2.0", "1.2.10", "1.2.9", "0.9.9"].map((text) => parseVersion(text)!);
    expect(order.sort(compareVersions).map((v) => `${v.major}.${v.minor}.${v.patch}`)).toEqual([
      "0.9.9",
      "1.2.0",
      "1.2.9",
      "1.2.10",
      "1.10.0",
    ]);
  });

  it("splits a namespace URI into its family and version", () => {
    expect(versionOf(V2)).toEqual({ family: "http://sapwood.example/conformance/catalog", version: { major: 2, minor: 0, patch: 0 } });
    expect(versionOf("http://www.eclipse.org/emf/2002/Ecore")).toBeNull();
    expect(versionOf("http://x/a/1.0.0#//Box")).toBeNull();
    expect(versionOf("1.0.0")).toBeNull();
  });
});

describe("the package registry with several versions", () => {
  it("holds several versions of a family at once and lists them oldest first, with its parent's", () => {
    const parent = new PackageRegistry();
    parent.register(catalogAt("http://sapwood.example/conformance/catalog/1.10.0"));
    const registry = new PackageRegistry(parent);
    registry.register(v2);
    registry.register(v1);
    expect(registry.getEPackage(V1)).toBe(v1);
    expect(registry.getEPackage(V2)).toBe(v2);
    expect(registry.versions(V1)).toEqual([V1, "http://sapwood.example/conformance/catalog/1.10.0", V2]);
    expect(registry.versions("http://www.eclipse.org/emf/2002/Ecore")).toEqual([]);
  });

  it("keeps the version required per family, falling back to the parent's", () => {
    const parent = new PackageRegistry();
    parent.require(V1);
    const registry = new PackageRegistry(parent);
    expect(registry.requiredVersion(V2)).toBe(V1);
    registry.require(V2);
    expect(registry.requiredVersion(V1)).toBe(V2);
    expect(parent.requiredVersion(V2)).toBe(V1);
    expect(registry.requiredVersion("http://www.eclipse.org/emf/2002/Ecore")).toBeNull();
    expect(() => registry.require("http://www.eclipse.org/emf/2002/Ecore")).toThrow(SapwoodError);
  });
});

describe("Resource.load and versions", () => {
  it("refuses a document older than the version required, before reading it", async () => {
    const { resource } = await setUp(V2, v1);
    const error = await resource.load().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(VersionMismatch);
    expect((error as VersionMismatch).kind).toBe("VersionMismatch");
    expect((error as VersionMismatch).found).toBe(V1);
    expect((error as VersionMismatch).required).toBe(V2);
    expect(resource.isLoaded).toBe(false);
    expect(resource.contents.size).toBe(0);
  });

  it("loads a document at or above the version required", async () => {
    const same = await setUp(V2, v2);
    await same.resource.load();
    expect(same.resource.contents.get(0).eClass().ePackage).toBe(v2);
    const newer = await setUp(V1, v2);
    await newer.resource.load();
    expect(newer.resource.isReadOnly).toBe(false);
    expect(newer.resource.contents.get(0).eClass().ePackage).toBe(v2);
  });

  it("reads an older document read-only against its own version with readOnlyOlderVersions", async () => {
    const { resource } = await setUp(V2, v1);
    await resource.load({ readOnlyOlderVersions: true });
    expect(resource.isLoaded).toBe(true);
    expect(resource.isReadOnly).toBe(true);
    const box = resource.contents.get(0);
    expect(box.eClass().ePackage).toBe(v1);
    expect(box.eGet("size")).toBe(3);
    expect(() => box.eSet("size", 4)).toThrow(SapwoodError);
    const note = (box.eGet("items") as EList<EObject>).get(0);
    expect(() => note.eSet("text", "x")).toThrow(SapwoodError);
    expect(() => (box.eGet("items") as EList<EObject>).clear()).toThrow(SapwoodError);
    expect(() => resource.contents.clear()).toThrow(SapwoodError);
    expect(() => resource.contents.add(create(v1.getEClassifier("Box") as EClass))).toThrow(SapwoodError);

    resource.unload();
    expect(resource.isReadOnly).toBe(false);
  });

  it("does not check a document whose root names no version, or whose family has no requirement", async () => {
    const store = new MemoryURIHandler();
    const set = new ResourceSet();
    set.packageRegistry.register(v1);
    set.uriConverter.handlers.push(store);
    const box = create(v1.getEClassifier("Box") as EClass);
    const out = set.createResource("mem:/plain.json");
    out.contents.add(box);
    await store.write("mem:/plain.json", new TextEncoder().encode(stringifyEmfJson(saveEmfJson(out))));
    out.unload();
    await out.load();
    expect(out.contents.size).toBe(1);
  });
});

describe("emfJsonFormat.rootNsURI", () => {
  it("reads the package of the first eClass key, not text that looks like one", async () => {
    const { emfJsonFormat } = await import("../src/index.js");
    const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
    const read = (text: string) => emfJsonFormat.rootNsURI?.(bytes(text)) ?? null;
    expect(read(`{"eClass" : "${V1}#//Box", "size": 3}`)).toBe(V1);
    expect(read(`[{"eClass":"${V2}#//Box"},{"eClass":"${V1}#//Box"}]`)).toBe(V2);
    expect(read(`{"text":"\\"eClass\\": \\"x#y\\"","eClass":"${V1}#//Note"}`)).toBe(V1);
    expect(read(`{"size": 3}`)).toBeNull();
    expect(read(`{"eClass":"Box"}`)).toBeNull();
  });
});
