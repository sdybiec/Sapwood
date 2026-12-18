import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MemoryURIHandler,
  ResourceSet,
  URI,
  type EList,
  type EObject,
  type EPackage,
  type EReference,
} from "@emf-sapwood/core";
import { ecoreFormat, xmiFormat } from "@emf-sapwood/xmi";
import { describe, expect, it } from "vitest";
import { partitionFileName, TesseraStore } from "../src/index.js";

// The stores were written by Tessera 2.5.0, and what Tessera and plain Java EMF read from them
// recorded, by the Java harness (TesseraFixtures).
const conformance = fileURLToPath(new URL("../../../conformance/", import.meta.url));

interface Recorded {
  readonly store: string;
  readonly root: string;
  readonly files: readonly string[];
  readonly tessera: unknown;
  readonly plain: unknown;
}

function recorded(name: string): Recorded {
  return JSON.parse(readFileSync(join(conformance, "fixtures", "tessera", `${name}.json`), "utf8")) as Recorded;
}

function base(name: string): string {
  return `http://sapwood.example/tessera/${name}`;
}

async function packageSet(): Promise<{ set: ResourceSet; pkg: EPackage }> {
  const store = new MemoryURIHandler();
  await store.write(URI.createURI("mem:/tessera.ecore"), readFileSync(join(conformance, "metamodels", "tessera.ecore")));
  const set = new ResourceSet();
  set.uriConverter.handlers.push(store);
  set.resourceFormats.register("ecore", ecoreFormat);
  const resource = set.createResource("mem:/tessera.ecore");
  await resource.load();
  return { set, pkg: resource.contents.get(0) as EPackage };
}

/** A resource set that serves one of the recorded stores, under its base URI. */
async function storeSet(name: string): Promise<{ set: ResourceSet; files: string[] }> {
  const { pkg } = await packageSet();
  const handler = new MemoryURIHandler("http");
  const folder = join(conformance, "fixtures", "tessera", name);
  const files: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        walk(path, `${prefix}${entry}/`);
      } else {
        files.push(`${prefix}${entry}`);
      }
    }
  };
  walk(folder, "");
  for (const file of files) {
    await handler.write(URI.createURI(`${base(name)}/${file}`), readFileSync(join(folder, file)));
  }
  const set = new ResourceSet();
  set.packageRegistry.register(pkg);
  set.uriConverter.handlers.push(handler);
  set.resourceFormats.register("xmi", xmiFormat);
  return { set, files };
}

function journalFiles(files: readonly string[]): () => Promise<string[]> {
  return () => Promise.resolve(files.filter((f) => f.startsWith("journal/")).map((f) => f.slice("journal/".length)));
}

/** The object as the harness dumps it: attributes as text, contained objects, and the IDs references name. */
function dump(object: EObject): Record<string, unknown> {
  const node: Record<string, unknown> = { eClass: object.eClass().name };
  for (const attribute of object.eClass().eAllAttributes) {
    if (object.eIsSet(attribute)) {
      node[attribute.name as string] = String(object.eGet(attribute));
    }
  }
  for (const reference of object.eClass().eAllReferences as readonly EReference[]) {
    if (!object.eIsSet(reference)) {
      continue;
    }
    if (reference.containment) {
      node[reference.name as string] = (object.eGet(reference) as EList<EObject>).toArray().map(dump);
    } else {
      const target = object.eGet(reference) as EObject;
      node[reference.name as string] = target.eIsProxy()
        ? { proxy: (target as unknown as { eProxyURI(): URI }).eProxyURI().fragment }
        : target.eGet("id");
    }
  }
  return node;
}

function rootId(record: Recorded): string {
  return record.root.slice("partitions/".length, -".xmi".length);
}

describe("reading a Tessera store", () => {
  for (const name of ["basic", "moved", "journal"]) {
    it(`reads the ${name} store as Tessera does`, async () => {
      const record = recorded(name);
      const { set, files } = await storeSet(name);
      const store = await TesseraStore.open(set, base(name), rootId(record), { journalFiles: journalFiles(files) });
      await set.resolveAll();
      expect(dump(store.root)).toEqual(record.tessera);
    });

    it(`reads the ${name} store as plain Java EMF does, without its journal`, async () => {
      const record = recorded(name);
      const { set } = await storeSet(name);
      const store = await TesseraStore.open(set, base(name), rootId(record));
      await set.resolveAll();
      expect(dump(store.root)).toEqual(record.plain);
    });
  }

  it("loads a partition only when it is reached", async () => {
    const record = recorded("basic");
    const { set } = await storeSet("basic");
    const store = await TesseraStore.open(set, base("basic"), rootId(record));
    const names = (): string[] => store.loadedPartitions.map((r) => r.uri.lastSegment ?? "").sort();
    expect(names()).toEqual(["r.xmi"]);

    // Resolving a list loads every partition it holds a proxy for: here, all three branches.
    const branches = (await store.get(store.root, "branches")) as EList<EObject>;
    const branch = branches.get(1);
    expect(branch.eGet("name")).toBe("Branch 1");
    expect(names()).toEqual(["b-0.xmi", "b-1.xmi", "b-2.xmi", "r.xmi"]);

    const shelf = ((await store.get(branch, "shelves")) as EList<EObject>).get(0);
    const book = (shelf.eGet("books") as EList<EObject>).get(0);
    expect(names()).toEqual(["b-0.xmi", "b-1.xmi", "b-2.xmi", "r.xmi", "s-1-0.xmi", "s-1-1.xmi"]);

    // The first book on a shelf is by a writer of the next branch, already loaded here.
    const writer = (await store.get(book, "author")) as EObject;
    expect(writer.eGet("id")).toBe("w-2-0");
    expect(names()).toEqual(["b-0.xmi", "b-1.xmi", "b-2.xmi", "r.xmi", "s-1-0.xmi", "s-1-1.xmi"]);
  });

  it("loads only the partition of the element it is asked for", async () => {
    const record = recorded("basic");
    const { set } = await storeSet("basic");
    const store = await TesseraStore.open(set, base("basic"), rootId(record));
    const names = (): string[] => store.loadedPartitions.map((r) => r.uri.lastSegment ?? "").sort();
    const branch = await store.getAt(store.root, "branches", 1);
    expect(branch.eGet("name")).toBe("Branch 1");
    expect(branch.eContainer()).toBe(store.root);
    expect(names()).toEqual(["b-1.xmi", "r.xmi"]);
    const shelf = await store.getAt(branch, "shelves", 0);
    const book = (shelf.eGet("books") as EList<EObject>).get(0);
    expect(names()).toEqual(["b-1.xmi", "r.xmi", "s-1-0.xmi"]);
    const writer = (await store.get(book, "author")) as EObject;
    expect(writer.eGet("id")).toBe("w-2-0");
    expect(names()).toEqual(["b-1.xmi", "b-2.xmi", "r.xmi", "s-1-0.xmi"]);
    expect((store.root.eGet("branches") as EList<EObject>).get(0).eIsProxy()).toBe(true);
  });

  it("unloads a partition and loads it again when it is reached", async () => {
    const record = recorded("basic");
    const { set } = await storeSet("basic");
    const store = await TesseraStore.open(set, base("basic"), rootId(record));
    const branch = ((await store.get(store.root, "branches")) as EList<EObject>).get(0);
    expect(branch.eGet("name")).toBe("Branch 0");
    const partition = store.loadedPartitions.find((r) => r.uri.lastSegment === "b-0.xmi");
    expect(partition).toBeDefined();
    store.unload(partition!);
    expect(store.loadedPartitions.map((r) => r.uri.lastSegment).sort()).toEqual(["b-1.xmi", "b-2.xmi", "r.xmi"]);
    expect(((store.root.eGet("branches") as EList<EObject>).get(0)).eIsProxy()).toBe(true);

    const again = ((await store.get(store.root, "branches")) as EList<EObject>).get(0);
    expect(again.eGet("name")).toBe("Branch 0");
    expect(() => store.unload(store.loadedPartitions[0]!)).toThrow(/root/);
  });

  it("names partition files as Tessera does, safe for file systems that ignore case", () => {
    expect(partitionFileName("_OgMzA")).toBe("_~og~mz~a");
    expect(partitionFileName("a~b")).toBe("a~~b");
    expect(partitionFileName("b-0")).toBe("b-0");
  });

  it("ignores a journal that was never committed", async () => {
    const record = recorded("journal");
    const { set, files } = await storeSet("journal");
    const handler = set.uriConverter.handlers.find((h) => h.canHandle(URI.createURI(base("journal"))))!;
    const journal = URI.createURI(`${base("journal")}/journal/save.journal`);
    const text = new TextDecoder().decode((await handler.read(journal)).contents);
    await handler.write(journal, new TextEncoder().encode(text.replace(/END \d+\s*$/, "")));
    const store = await TesseraStore.open(set, base("journal"), rootId(record), { journalFiles: journalFiles(files) });
    await set.resolveAll();
    expect(dump(store.root)).toEqual(record.plain);
  });
});
