import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryURIHandler, PackageRegistry, ResourceFormatRegistry, globalRegistry, ResourceSet, VersionMismatch, type ResourceFormat } from "@emf-sapwood/core";
import { describe, expect, it } from "vitest";
import { generateEvolution, generateModel, readEvolution } from "../src/index.js";
import { allowUpToNewestVersion, EVOLUTION, PACKAGES, registerDocuments, registerOlderVersions, VERSIONS } from "./generated/shelf/versions.js";
import { ShelfFeatures, shelfPackage } from "./generated/shelf/shelf-package.js";
import { library240Package } from "./generated/cambium-library/library240-package.js";
import { Library240Factory } from "./generated/cambium-library/library240-factory.js";
import { person110Package } from "./generated/cambium-library/person110/person110-package.js";
import { Person110Factory } from "./generated/cambium-library/person110/person110-factory.js";
import { VERSIONS as LIBRARY_VERSIONS } from "./generated/cambium-library/versions.js";

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
// Both written by Sapwood for Java (EvolutionManifest) from Cambium's evolutions, so reading them
// checks that both runtimes agree on every hash.
const SHELF = at("../../../conformance/metamodels/evolution/shelf.evolution.json");
const LIBRARY = at("../../../conformance/metamodels/cambium/library.evolution.json");
// The same model as Cambium declares it: generated packages, each known by its .genmodel.
const GENERATED_LIBRARY = at("../../../conformance/metamodels/cambium/library-generated.evolution.json");
const SHARED_GENMODEL = at("../../../conformance/metamodels/cambium-shared/library.evolution.json");

/** Every `.ts` file under `dir`, by its path relative to it. */
async function written(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries.filter((path) => path.endsWith(".ts")).map((path) => relative(".", path)).sort();
}

async function checkGenerated(manifest: string, out: string): Promise<void> {
  if (process.env["SAPWOOD_REGENERATE"] === "1") {
    await generateEvolution(manifest, out);
  }
  const scratch = await mkdtemp(join(tmpdir(), "sapwood-evolution-"));
  const files = await generateEvolution(manifest, scratch);
  expect(await written(out)).toEqual(files.map((f) => f.path).sort());
  for (const file of files) {
    expect(await readFile(join(out, file.path), "utf8"), file.path).toBe(file.contents);
  }
}

describe("an evolution generated from its manifest", () => {
  it("is what the generator writes for the Shelf lineage", async () => {
    await checkGenerated(SHELF, at("./generated/shelf"));
  });

  it("generates classes for the newest version only", () => {
    expect(shelfPackage.nsURI).toBe("http://sapwood.dev/Shelf/2.0.0");
    expect(ShelfFeatures.ITEM__LABEL.name).toBe("label");
  });

  it("lists every model version, oldest first, with the manifest's hashes", async () => {
    const manifest = JSON.parse(await readFile(SHELF, "utf8")) as { models: { version: string; packages: { nsURI: string; hash: string }[] }[] };
    expect(EVOLUTION).toBe("Shelf");
    expect(VERSIONS.map((v) => v.version)).toEqual(["1.0.0", "1.1.0", "2.0.0"]);
    expect(VERSIONS.map((v) => v.packages.map((nsURI) => [nsURI, PACKAGES.get(nsURI)?.hash]))).toEqual(
      manifest.models.map((m) => m.packages.map((p) => [p.nsURI, p.hash])),
    );
  });

  it("registers the older versions, so that the registry knows the whole evolution", () => {
    const registry = new PackageRegistry(globalRegistry);
    const registered = registerOlderVersions(registry);
    expect(registered.map((p) => p.nsURI)).toEqual(["http://sapwood.dev/Shelf/1.0.0", "http://sapwood.dev/Shelf/1.1.0"]);
    expect(registry.versions("http://sapwood.dev/Shelf/2.0.0")).toEqual(VERSIONS.map((v) => v.packages[0]));
    const item = registry.getEPackage("http://sapwood.dev/Shelf/1.1.0")?.getEClassifier("Item");
    expect(item?.eClass().name).toBe("EClass");
    expect(registerOlderVersions(registry)).toEqual([]);
  });

  it("is what the generator writes for Library 2.4.0 with its dependent Person 1.1.0", async () => {
    await checkGenerated(LIBRARY, at("./generated/cambium-library"));
  });

  it("puts a model's dependent package in its own folder of the same npm package", () => {
    expect(LIBRARY_VERSIONS).toEqual([
      {
        version: "2.4.0",
        resource: { extension: "xmi", contentType: "http://www.humanfactor.com/Library/2.4.0" },
        packages: ["http://www.humanfactor.com/Library/2.4.0", "http://www.humanfactor.com/Person/1.1.0"],
      },
    ]);
    expect(globalRegistry.getEPackage("http://www.humanfactor.com/Person/1.1.0")).toBe(person110Package);
    const library = library240Package.getEClassifier("Library") as unknown as { getEStructuralFeature(name: string): { eType: unknown } | null };
    // The reference into Person's metamodel names its namespace URI, and is resolved to the registered package.
    expect(library.getEStructuralFeature("patrons")?.eType).toBe(person110Package.getEClassifier("Person"));
  });

  it("types a feature by a dependent package's generated class", async () => {
    const source = await readFile(at("./generated/cambium-library/Library.ts"), "utf8");
    expect(source).toContain('import type { Person } from "./person110/Person.js";');
    expect(source).toMatch(/patrons: EList<Person>/);
    const library = Library240Factory.createLibrary();
    const person = Person110Factory.createPerson();
    library.patrons.add(person);
    const resourceSet = new ResourceSet();
    resourceSet.createResource("l.json").contents.add(library);
    expect(person.eContainer()).toBe(library);
    expect(await readFile(at("./generated/cambium-library/index.ts"), "utf8")).toContain('export * as person110 from "./person110/index.js";');
  });

  it("declares the newest model version as the newest allowed, and on request as required", () => {
    const registry = new PackageRegistry(globalRegistry);
    allowUpToNewestVersion(registry);
    expect(registry.newestAllowed("http://sapwood.dev/Shelf/1.0.0")).toBe("http://sapwood.dev/Shelf/2.0.0");
    expect(registry.requiredVersion("http://sapwood.dev/Shelf/1.0.0")).toBeNull();
    const strict = new PackageRegistry(globalRegistry);
    allowUpToNewestVersion(strict, { requireNewest: true });
    expect(strict.newestAllowed("http://sapwood.dev/Shelf/3.0.0")).toBe("http://sapwood.dev/Shelf/2.0.0");
    expect(strict.requiredVersion("http://sapwood.dev/Shelf/1.0.0")).toBe("http://sapwood.dev/Shelf/2.0.0");
  });

  it("refuses a newer document once the newest version is declared", async () => {
    const set = new ResourceSet();
    registerOlderVersions(set.packageRegistry);
    allowUpToNewestVersion(set.packageRegistry);
    const newer = "http://sapwood.dev/Shelf/3.0.0";
    const store = new MemoryURIHandler();
    await store.write("mem:/newer.json", new TextEncoder().encode(JSON.stringify({ eClass: `${newer}#//Shelf` })));
    set.uriConverter.handlers.push(store);
    const error = await set.createResource("mem:/newer.json").load().then(
      () => null,
      (e: unknown) => e as VersionMismatch,
    );
    expect(error).toBeInstanceOf(VersionMismatch);
    expect(error?.direction).toBe("newer");
    expect(error?.found).toBe(newer);
  });

  it("registers a format for every model version's documents", () => {
    const registry = new ResourceFormatRegistry();
    const format: ResourceFormat = { read: () => undefined, write: () => new Uint8Array() };
    registerDocuments(format, registry);
    expect(registry.getFormat("a/b.xmi")).toBe(format);
    expect(registry.getFormat("a/b", "http://sapwood.dev/Shelf/1.0.0")).toBe(format);
    expect(registry.getFormat("a/b.json")).toBeNull();
  });

  it("is what the generator writes for a model whose packages are known by their .genmodel", async () => {
    await checkGenerated(GENERATED_LIBRARY, at("./generated/cambium-library-genmodel"));
  });

  it("reads each of the packages one .genmodel holds, linked to each other, with Java's hashes", async () => {
    // Cambium's Library 2.3.0 bundle keeps Library and its dependent Person 1.1.1 in one .genmodel.
    const evolution = await readEvolution(SHARED_GENMODEL);
    const packages = evolution.models[0]?.packages ?? [];
    expect(packages.map((each) => each.pkg.nsURI)).toEqual(["http://www.humanfactor.com/Library/2.3.0", "http://www.humanfactor.com/Person/1.1.1"]);
    expect(packages[0]?.pkg).not.toBe(packages[1]?.pkg);
  });

  it("generates a .genmodel's package with its settings and the same metamodel as its .ecore", async () => {
    const out = at("./generated/cambium-library-genmodel");
    // The .genmodel's prefixes name the constants; its property None leaves 'patrons' without an accessor.
    expect(await readFile(join(out, "library240-factory.ts"), "utf8")).toContain("export const LibraryFactory = {");
    expect(await readFile(join(out, "person110/person110-factory.ts"), "utf8")).toContain("export const PersonFactory = {");
    const library = await readFile(join(out, "Library.ts"), "utf8");
    expect(library).toContain("'patrons' has no accessor: its genmodel property is None.");
    expect(library).toMatch(/eGet\(feature: typeof LibraryPackage\.LIBRARY__PATRONS\): EList<Person>;/);
    const metamodel = (path: string): Promise<string> => readFile(path, "utf8").then((text) => text.slice(text.indexOf("const METAMODEL"), text.indexOf("\n};\n")));
    expect(await metamodel(join(out, "library240-package.ts"))).toBe(await metamodel(at("./generated/cambium-library/library240-package.ts")));
  });

  it("refuses an entry that names both an .ecore file and a .genmodel", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sapwood-evolution-"));
    const manifest = JSON.parse(await readFile(GENERATED_LIBRARY, "utf8")) as { models: { packages: { ecore?: string; genmodel: string }[] }[] };
    const entry = manifest.models[0]?.packages[0] as { ecore?: string; genmodel: string };
    entry.ecore = "Library/2.4.0/library.ecore";
    const path = join(dir, "m.json");
    await writeFile(path, JSON.stringify(manifest));
    await expect(readEvolution(path)).rejects.toThrow(/must name either an \.ecore file or a \.genmodel/);
  });

  it("refuses a package whose hash is not the manifest's", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sapwood-evolution-"));
    const manifest = JSON.parse(await readFile(LIBRARY, "utf8")) as { models: { packages: { ecore: string; hash: string }[] }[] };
    for (const model of manifest.models) {
      for (const p of model.packages) {
        p.ecore = join(at("../../../conformance/metamodels/cambium"), p.ecore);
      }
    }
    (manifest.models[0]?.packages[1] as { hash: string }).hash = "sha256:" + "0".repeat(64);
    const altered = join(dir, "library.evolution.json");
    await writeFile(altered, JSON.stringify(manifest));
    await expect(generateEvolution(altered, join(dir, "out"))).rejects.toThrow(/Library 2\.4\.0, Person 1\.1\.0: .* has the hash sha256:10915811/);
  });

  it("refuses a manifest of another format", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sapwood-evolution-"));
    const path = join(dir, "m.json");
    await writeFile(path, JSON.stringify({ format: "other/1", name: "X", models: [] }));
    await expect(readEvolution(path)).rejects.toThrow(/not an evolution manifest/);
  });

  it("refuses a model whose packages would share a folder", async () => {
    const { models } = await readEvolution(LIBRARY);
    const library = models[0]?.packages[0]?.pkg;
    expect(() => generateModel([library!, library!])).toThrow(/two packages would be generated in the folder/);
  });
});
