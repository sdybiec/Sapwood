import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { PackageRegistry, globalRegistry, ResourceSet } from "@sapwood/core";
import { describe, expect, it } from "vitest";
import { generateEvolution, generateModel, readEvolution } from "../src/index.js";
import { EVOLUTION, PACKAGES, registerOlderVersions, VERSIONS } from "./generated/shelf/versions.js";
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
      { version: "2.4.0", packages: ["http://www.humanfactor.com/Library/2.4.0", "http://www.humanfactor.com/Person/1.1.0"] },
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
