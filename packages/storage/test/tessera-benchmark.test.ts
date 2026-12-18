import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MemoryURIHandler,
  ResourceSet,
  URI,
  type EList,
  type EObject,
  type EPackage,
  type StoredContents,
  type URIHandler,
} from "@emf-sapwood/core";
import { ecoreFormat, xmiFormat } from "@emf-sapwood/xmi";
import { describe, expect, it } from "vitest";
import { TesseraStore } from "../src/index.js";

// The partitioning benchmark of the specification, confirmed for phase 4 (ADR 0056): open a model of
// a million objects in a Tessera store, reach one object deep in it, and load under 5% of it.
//
// A store that size is too large to keep, so it is made on demand: a URI handler writes each
// partition file only when it is read, in the layout Tessera gives the conformance suite's model.
// The first test holds the generator to Tessera: made at the size of the recorded `basic` store,
// every partition file is byte for byte what Tessera 2.5.0 wrote.

const conformance = fileURLToPath(new URL("../../../conformance/", import.meta.url));
const NS = "http://sapwood.example/conformance/tessera/1.0.0";

interface Shape {
  readonly branches: number;
  readonly shelves: number;
  readonly books: number;
}

/** How many objects a store of this shape holds: a region, its branches, their writers and shelves, and the books. */
function objects(shape: Shape): number {
  const { branches, shelves, books } = shape;
  return 1 + branches + branches * shelves + branches * shelves + branches * shelves * books;
}

const HEADER = '<?xml version="1.0" encoding="ASCII"?>\n';

function open(eClass: string, id: string, name: string): string {
  return `<tessera:${eClass} xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:tessera="${NS}" xmi:id="${id}" id="${id}" name="${name}">\n`;
}

/**
 * The partition file Tessera writes for a store of this shape: as the harness builds the model,
 * with as many writers in a branch as it has shelves, the first book on a shelf by a writer of the
 * next branch, and the others by one of its own.
 */
function partition(shape: Shape, file: string): string | null {
  const { branches, shelves, books } = shape;
  if (file === "r.xmi") {
    let text = HEADER + open("Region", "r", "Region");
    for (let b = 0; b < branches; b++) {
      text += `  <branches href="b-${b}.xmi#b-${b}"/>\n`;
    }
    return `${text}</tessera:Region>\n`;
  }
  const branch = /^b-(\d+)\.xmi$/.exec(file);
  if (branch !== null) {
    const b = Number(branch[1]);
    if (b >= branches) {
      return null;
    }
    let text = HEADER + open("Branch", `b-${b}`, `Branch ${b}`);
    for (let s = 0; s < shelves; s++) {
      text += `  <shelves href="s-${b}-${s}.xmi#s-${b}-${s}"/>\n`;
    }
    for (let w = 0; w < shelves; w++) {
      text += `  <writers xmi:id="w-${b}-${w}" id="w-${b}-${w}" name="Writer ${b}.${w}"/>\n`;
    }
    return `${text}</tessera:Branch>\n`;
  }
  const shelf = /^s-(\d+)-(\d+)\.xmi$/.exec(file);
  if (shelf !== null) {
    const b = Number(shelf[1]);
    const s = Number(shelf[2]);
    if (b >= branches || s >= shelves) {
      return null;
    }
    let text = HEADER + open("Shelf", `s-${b}-${s}`, `Shelf ${b}.${s}`);
    for (let k = 0; k < books; k++) {
      const by = k === 0 ? (b + 1) % branches : b;
      text += `  <books xmi:id="k-${b}-${s}-${k}" id="k-${b}-${s}-${k}" name="Book ${b}.${s}.${k}">\n`;
      text += `    <author href="b-${by}.xmi#w-${by}-${s}"/>\n`;
      text += "  </books>\n";
    }
    return `${text}</tessera:Shelf>\n`;
  }
  return null;
}

/** Serves a store of this shape under `base`, making each partition file when it is read. */
class GeneratedStore implements URIHandler {
  readonly #prefix: string;
  readonly #shape: Shape;
  reads = 0;

  constructor(base: string, shape: Shape) {
    this.#prefix = `${base}/partitions/`;
    this.#shape = shape;
  }

  canHandle(uri: URI): boolean {
    return uri.toString().startsWith(this.#prefix);
  }

  read(uri: URI): Promise<StoredContents> {
    const text = partition(this.#shape, uri.trimFragment().toString().slice(this.#prefix.length));
    if (text === null) {
      return Promise.reject(new Error(`nothing is stored under '${uri}'`));
    }
    this.reads++;
    return Promise.resolve({ contents: new TextEncoder().encode(text), contentType: null });
  }

  exists(uri: URI): Promise<boolean> {
    return Promise.resolve(partition(this.#shape, uri.trimFragment().toString().slice(this.#prefix.length)) !== null);
  }

  write(): Promise<void> {
    return Promise.reject(new Error("read only"));
  }

  delete(): Promise<void> {
    return Promise.reject(new Error("read only"));
  }
}

async function tesseraPackage(): Promise<EPackage> {
  const store = new MemoryURIHandler();
  await store.write(URI.createURI("mem:/tessera.ecore"), readFileSync(join(conformance, "metamodels", "tessera.ecore")));
  const set = new ResourceSet();
  set.uriConverter.handlers.push(store);
  set.resourceFormats.register("ecore", ecoreFormat);
  const resource = set.createResource("mem:/tessera.ecore");
  await resource.load();
  return resource.contents.get(0) as EPackage;
}

/** The objects in memory: every object of every loaded partition that is not a proxy. */
function loaded(store: TesseraStore): number {
  const seen = new Set<EObject>();
  for (const partition of store.loadedPartitions) {
    for (const root of partition.contents.toArray()) {
      seen.add(root);
      for (const each of root.eAllContents()) {
        if (!each.eIsProxy()) {
          seen.add(each);
        }
      }
    }
  }
  return seen.size;
}

describe("the partitioning benchmark", () => {
  it("makes partition files as Tessera writes them", () => {
    const folder = join(conformance, "fixtures", "tessera", "basic", "partitions");
    const files = readdirSync(folder).sort();
    expect(files).toHaveLength(10);
    for (const file of files) {
      expect(partition({ branches: 3, shelves: 2, books: 2 }, file)).toBe(readFileSync(join(folder, file), "utf8"));
    }
  });

  it("opens a model of a million objects and reaches one deep in it, loading under 5% of it", async () => {
    const shape: Shape = { branches: 100, shelves: 10, books: 1000 };
    const total = objects(shape);
    expect(total).toBeGreaterThanOrEqual(1_000_000);
    const base = "http://sapwood.example/tessera/benchmark";
    const generated = new GeneratedStore(base, shape);
    const set = new ResourceSet();
    set.packageRegistry.register(await tesseraPackage());
    set.uriConverter.handlers.push(generated);
    set.resourceFormats.register("xmi", xmiFormat);

    const heapBefore = process.memoryUsage().heapUsed;
    const started = performance.now();
    const store = await TesseraStore.open(set, base, "r");
    const opened = performance.now();
    const branch = await store.getAt(store.root, "branches", 57);
    const shelf = await store.getAt(branch, "shelves", 3);
    const book = (shelf.eGet("books") as EList<EObject>).get(0);
    const author = (await store.get(book, "author")) as EObject;
    const reached = performance.now();

    expect(book.eGet("id")).toBe("k-57-3-0");
    expect(author.eGet("id")).toBe("w-58-3");
    const count = loaded(store);
    const share = count / total;
    // eslint-disable-next-line no-console
    console.log(
      [
        `partitioning benchmark: ${total.toLocaleString("en-US")} objects in ${shape.branches * (1 + shape.shelves) + 1} partitions`,
        `  loaded ${count.toLocaleString("en-US")} objects (${(share * 100).toFixed(3)}%) from ${generated.reads} partitions`,
        `  open ${(opened - started).toFixed(1)} ms, reach the book and its author ${(reached - opened).toFixed(1)} ms`,
        `  heap +${((process.memoryUsage().heapUsed - heapBefore) / 1024 / 1024).toFixed(1)} MiB`,
      ].join("\n"),
    );
    expect(generated.reads).toBe(4);
    expect(share).toBeLessThan(0.05);
  });
});
